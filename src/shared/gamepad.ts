/**
 * 手柄输入（specs/2026-12-17-gamepad.md 第 7、9、10.2 节）：标准布局的逻辑按钮、摇杆和扳机的阈值、按键状态机 PadTracker、
 * 页面 × 场景 → 动作的映射表、可信按键白名单。纯函数，不依赖 DOM 和 Electron，主进程和页面共用。
 */
import type { NavDir } from './spatial-nav'

/** 确认键位置（gamepad 7.4）：south 为下方键（Xbox A、PlayStation ✕），east 为右方键（Switch A），返回键随之对调 */
export type GamepadConfirm = 'south' | 'east'

/** 逻辑按钮。confirm / back 由确认键位置决定是 0 号还是 1 号键；主页键、L3、R3 不用（gamepad 7.1） */
export type PadButton = 'confirm' | 'back' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'select' | 'menu' | NavDir

export const PAD_BUTTONS: readonly PadButton[] = ['confirm', 'back', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'menu', 'up', 'down', 'left', 'right']

/** 读手柄时只用到 Gamepad 的这几个字段；单元测试和假手柄（gamepad 16.2）按这个结构构造 */
export interface RawPad {
  index: number
  mapping: string
  buttons: readonly { pressed: boolean; value: number }[]
  axes: readonly number[]
}

/** 摇杆、扳机的阈值（gamepad 7.2） */
export const STICK_DEADZONE = 0.25
export const STICK_PRESS = 0.6
export const STICK_RELEASE = 0.4
/** 一个轴明显占优：较大的轴 ≥ 较小的轴 × 1.2 */
export const STICK_DOMINANCE = 1.2
export const TRIGGER_PRESS = 0.5
export const TRIGGER_RELEASE = 0.3

/**
 * 左摇杆当十字键用：幅度 ≥ 0.6 且一个轴明显占优时算对应方向按下，幅度降到 0.4 以下算松开（滞回）。
 * 按着时换了方向（另一个轴明显占优）就换成新方向；两个轴差不多时保持原方向
 */
export function stickDirection(x: number, y: number, prev: NavDir | null): NavDir | null {
  const mag = Math.hypot(x, y)
  if (mag < STICK_DEADZONE) return null
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  const dominant: NavDir | null = ax >= ay * STICK_DOMINANCE ? (x > 0 ? 'right' : 'left') : ay >= ax * STICK_DOMINANCE ? (y > 0 ? 'down' : 'up') : null
  if (prev) {
    if (mag < STICK_RELEASE) return null
    return dominant && mag >= STICK_PRESS ? dominant : prev
  }
  return mag >= STICK_PRESS ? dominant : null
}

/** 右摇杆滚动速度（px/s，gamepad 8.4）：死区 0.25 以内为 0，之后按平方增长，推满约 2000px/s */
export function scrollSpeed(v: number): number {
  const a = Math.abs(v)
  if (a <= STICK_DEADZONE) return 0
  const k = (Math.min(a, 1) - STICK_DEADZONE) / (1 - STICK_DEADZONE)
  return Math.sign(v) * k * k * 2000
}

/** 右摇杆的输出：多个手柄时取幅度较大的那个 */
export function rightStick(pads: readonly RawPad[]): { x: number; y: number } {
  let out = { x: 0, y: 0 }
  for (const p of pads) {
    if (p.mapping !== 'standard') continue
    const x = p.axes[2] ?? 0
    const y = p.axes[3] ?? 0
    if (Math.hypot(x, y) > Math.hypot(out.x, out.y)) out = { x, y }
  }
  return { x: scrollSpeed(out.x) === 0 ? 0 : out.x, y: scrollSpeed(out.y) === 0 ? 0 : out.y }
}

export interface RepeatSpec {
  /** 首次重复前等多久（ms） */
  delay: number
  /** 之后每隔多久重复一次（ms） */
  interval: number
}

export type PadEventKind = 'press' | 'repeat' | 'release'
export interface PadEvent {
  kind: PadEventKind
  button: PadButton
}

interface PadSlot {
  stick: NavDir | null
  lt: boolean
  rt: boolean
}

interface Held {
  /** 下一次重复的时间，null 表示不重复 */
  next: number | null
  interval: number
}

/**
 * 按键状态机（gamepad 7.3、7.5）：每帧传入所有手柄的原始状态，输出逻辑按钮的按下、按住重复、松开。
 * - 只处理 mapping 为 standard 的手柄；多个手柄（含驱动工具多映射出来的虚拟手柄）按"或"合并，同一个键只算一次；
 * - 十字键和左摇杆合并成同一组方向键；
 * - 重复间隔由调用方在按下时给出（写在映射表里，不写在这里）；
 * - baseline()：当时已经按着的键算"按住"，要先松开再按下才算一次按键（成为响应页面时调用，gamepad 6.3）。
 */
export class PadTracker {
  private slots = new Map<number, PadSlot>()
  private held = new Map<PadButton, Held>()
  /** baseline 时按着、还没松开过的键：不产生事件 */
  private ignored = new Set<PadButton>()
  private confirm: GamepadConfirm = 'south'

  setConfirm(c: GamepadConfirm) {
    if (c === this.confirm) return
    this.confirm = c
    // 对调时正按着的键先作废：0、1 号键换了名字，按着的那个要松开后重新按下才算
    const swapped = this.held.has('confirm') || this.held.has('back')
    for (const b of this.held.keys()) this.ignored.add(b)
    if (swapped) {
      this.ignored.add('confirm')
      this.ignored.add('back')
    }
    this.held.clear()
  }

  /** 当前按着的逻辑按钮（各手柄按"或"合并） */
  private pressed(pads: readonly RawPad[]): Set<PadButton> {
    const out = new Set<PadButton>()
    const seen = new Set<number>()
    for (const p of pads) {
      if (p.mapping !== 'standard') continue
      seen.add(p.index)
      const slot = this.slots.get(p.index) ?? { stick: null, lt: false, rt: false }
      this.slots.set(p.index, slot)
      const b = (i: number) => !!p.buttons[i]?.pressed
      const v = (i: number) => p.buttons[i]?.value ?? (b(i) ? 1 : 0)
      const south = this.confirm === 'south'
      if (b(0)) out.add(south ? 'confirm' : 'back')
      if (b(1)) out.add(south ? 'back' : 'confirm')
      if (b(2)) out.add('x')
      if (b(3)) out.add('y')
      if (b(4)) out.add('lb')
      if (b(5)) out.add('rb')
      // 扳机是模拟量：0.5 按下、0.3 以下松开
      slot.lt = slot.lt ? v(6) >= TRIGGER_RELEASE : v(6) >= TRIGGER_PRESS
      slot.rt = slot.rt ? v(7) >= TRIGGER_RELEASE : v(7) >= TRIGGER_PRESS
      if (slot.lt) out.add('lt')
      if (slot.rt) out.add('rt')
      if (b(8)) out.add('select')
      if (b(9)) out.add('menu')
      if (b(12)) out.add('up')
      if (b(13)) out.add('down')
      if (b(14)) out.add('left')
      if (b(15)) out.add('right')
      slot.stick = stickDirection(p.axes[0] ?? 0, p.axes[1] ?? 0, slot.stick)
      if (slot.stick) out.add(slot.stick)
    }
    for (const i of [...this.slots.keys()]) if (!seen.has(i)) this.slots.delete(i)
    return out
  }

  /** 成为响应页面时：当时按着的键先松开才算（gamepad 6.3） */
  baseline(pads: readonly RawPad[]) {
    this.held.clear()
    this.ignored = this.pressed(pads)
  }

  /** 失去响应资格：停掉按住重复，不产生松开事件；之后仍按着的键要先松开 */
  reset() {
    for (const b of this.held.keys()) this.ignored.add(b)
    this.held.clear()
  }

  /** 是否有键按着（有按住重复要处理） */
  get busy() {
    return this.held.size > 0
  }

  update(pads: readonly RawPad[], now: number, repeatFor: (b: PadButton) => RepeatSpec | null | undefined): PadEvent[] {
    const down = this.pressed(pads)
    const events: PadEvent[] = []
    for (const b of [...this.ignored]) if (!down.has(b)) this.ignored.delete(b)
    for (const [b, h] of [...this.held]) {
      if (!down.has(b)) {
        this.held.delete(b)
        events.push({ kind: 'release', button: b })
      } else if (h.next !== null && now >= h.next) {
        h.next = now + h.interval
        events.push({ kind: 'repeat', button: b })
      }
    }
    for (const b of PAD_BUTTONS) {
      if (!down.has(b) || this.held.has(b) || this.ignored.has(b)) continue
      const r = repeatFor(b)
      this.held.set(b, { next: r ? now + r.delay : null, interval: r?.interval ?? 0 })
      events.push({ kind: 'press', button: b })
    }
    return events
  }
}

// ---- 可信按键（gamepad 10.2）----

/** 白名单：页面只能说"要哪个动作"，具体按键由主进程决定 */
export type GamepadKey =
  | 'play-pause'
  | 'seek-back-10'
  | 'seek-forward-10'
  | 'seek-back-5'
  | 'seek-forward-5'
  | 'volume-up'
  | 'volume-down'
  | 'fullscreen'
  | 'mute'
  | 'captions'
  | 'theater'
  | 'next'
  | 'previous'
  | 'speed-up'
  | 'speed-down'
  | 'escape'
  | 'arrow-up'
  | 'arrow-down'

export interface KeySpec {
  /** webContents.sendInputEvent 的 keyCode（Electron accelerator 的键名） */
  keyCode: string
  shift?: boolean
  /** 可打印字符：keyDown 之后还要发 char */
  char?: string
  /** 页面里收到的 KeyboardEvent.key，用来识别"这是手柄自己发的按键"（gamepad 8.7） */
  domKey: string
}

/** YouTube 快捷键（实测 theater 2.3、gamepad 3.1）。`>` / `<` 用 Shift 加句号 / 逗号，M0 确认 */
export const GAMEPAD_KEYS: Record<GamepadKey, KeySpec> = {
  'play-pause': { keyCode: 'k', char: 'k', domKey: 'k' },
  'seek-back-10': { keyCode: 'j', char: 'j', domKey: 'j' },
  'seek-forward-10': { keyCode: 'l', char: 'l', domKey: 'l' },
  'seek-back-5': { keyCode: 'Left', domKey: 'ArrowLeft' },
  'seek-forward-5': { keyCode: 'Right', domKey: 'ArrowRight' },
  'volume-up': { keyCode: 'Up', domKey: 'ArrowUp' },
  'volume-down': { keyCode: 'Down', domKey: 'ArrowDown' },
  fullscreen: { keyCode: 'f', char: 'f', domKey: 'f' },
  mute: { keyCode: 'm', char: 'm', domKey: 'm' },
  captions: { keyCode: 'c', char: 'c', domKey: 'c' },
  theater: { keyCode: 't', char: 't', domKey: 't' },
  next: { keyCode: 'N', shift: true, char: 'N', domKey: 'N' },
  previous: { keyCode: 'P', shift: true, char: 'P', domKey: 'P' },
  'speed-up': { keyCode: '>', shift: true, char: '>', domKey: '>' },
  'speed-down': { keyCode: '<', shift: true, char: '<', domKey: '<' },
  escape: { keyCode: 'Escape', domKey: 'Escape' },
  'arrow-up': { keyCode: 'Up', domKey: 'ArrowUp' },
  'arrow-down': { keyCode: 'Down', domKey: 'ArrowDown' },
}

export function isGamepadKey(v: unknown): v is GamepadKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(GAMEPAD_KEYS, v)
}

/** 手柄发起的可信输入（gamepad 10.2）。坐标是调用方视口内的 CSS 像素 */
export type GamepadInput =
  | { type: 'click'; x: number; y: number }
  | { type: 'hover'; x: number; y: number }
  | { type: 'key'; key: GamepadKey }
  /** 只有 browser 角色可用：滚动内置浏览器的内容视图，dy 为正表示向下 */
  | { type: 'wheel'; dx: number; dy: number }

/** 每个页面每秒最多这么多次可信输入，超出丢弃（gamepad 14） */
export const INPUT_RATE_LIMIT = 120
export const WHEEL_LIMIT = 2000

/** gamepad:input 载荷校验：不合法时返回原因，合法时返回规范后的输入。坐标是否在视图内由主进程再判断 */
export function parseGamepadInput(raw: unknown): { ok: true; input: GamepadInput } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'bad payload' }
  const p = raw as Record<string, unknown>
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (p.type === 'click' || p.type === 'hover') {
    if (!finite(p.x) || !finite(p.y)) return { ok: false, reason: 'bad point' }
    return { ok: true, input: { type: p.type, x: p.x, y: p.y } }
  }
  if (p.type === 'key') {
    if (!isGamepadKey(p.key)) return { ok: false, reason: 'key not allowed' }
    return { ok: true, input: { type: 'key', key: p.key } }
  }
  if (p.type === 'wheel') {
    if (!finite(p.dx) || !finite(p.dy) || Math.abs(p.dx) > WHEEL_LIMIT || Math.abs(p.dy) > WHEEL_LIMIT) return { ok: false, reason: 'bad wheel' }
    return { ok: true, input: { type: 'wheel', dx: p.dx, dy: p.dy } }
  }
  return { ok: false, reason: 'bad type' }
}

// ---- 按键映射（gamepad 第 9 节）----

export type GamepadPage = 'main' | 'player' | 'browser'

/**
 * 场景（gamepad 9）：优先级 手柄菜单 → 弹层（客户端设置 modal 等 / YouTube 弹层）→ 播放器铺满窗口 → 焦点在 Shorts 视频上 → 页面。
 * shorts-page 是在 Shorts 页上、焦点不在视频上（X、LB / RB 仍然控制 Shorts）
 */
export type GamepadScene = 'menu' | 'client-layer' | 'popup' | 'fill' | 'shorts' | 'shorts-page' | 'page'

export type GamepadAction =
  | `move-${NavDir}`
  | `key:${GamepadKey}`
  | 'confirm'
  | 'back'
  | 'menu'
  | 'switch-window'
  /** 主界面：打开卡片的"更多操作"菜单 */
  | 'card-menu'
  /** 主界面：聚焦 YouTube 搜索框 */
  | 'search'
  | 'page-up'
  | 'page-down'
  /** 内置浏览器：滚动网页 */
  | 'scroll-up'
  | 'scroll-down'
  | 'browser-back'
  | 'browser-forward'
  /** 设置 modal：上一个 / 下一个分组 */
  | 'tab-prev'
  | 'tab-next'
  /** 焦点在下拉框上时切换选项，不在下拉框上时同左 / 右移动 */
  | 'option-prev'
  | 'option-next'

export interface Binding {
  action: GamepadAction
  repeat?: RepeatSpec
}

/** 按住重复的间隔（gamepad 7.3） */
export const REPEAT_MOVE: RepeatSpec = { delay: 400, interval: 120 }
export const REPEAT_SEEK: RepeatSpec = { delay: 400, interval: 250 }
export const REPEAT_VOLUME: RepeatSpec = { delay: 400, interval: 150 }

type Table = Partial<Record<PadButton, Binding>>

const MOVES: Table = {
  up: { action: 'move-up', repeat: REPEAT_MOVE },
  down: { action: 'move-down', repeat: REPEAT_MOVE },
  left: { action: 'move-left', repeat: REPEAT_MOVE },
  right: { action: 'move-right', repeat: REPEAT_MOVE },
}

/** 所有页面（9.1）。右摇杆滚动不是按钮，由页面直接处理 */
const COMMON: Table = {
  ...MOVES,
  confirm: { action: 'confirm' },
  back: { action: 'back' },
  menu: { action: 'menu' },
  select: { action: 'switch-window' },
}

/** Shorts（9.3）：主界面和播放页都可能打开 Shorts */
const SHORTS_PAGE: Table = {
  x: { action: 'key:play-pause' },
  lb: { action: 'key:arrow-up' },
  rb: { action: 'key:arrow-down' },
}
const SHORTS: Table = {
  up: { action: 'key:arrow-up' },
  down: { action: 'key:arrow-down' },
  confirm: { action: 'key:play-pause' },
}

/** 手柄菜单（9.5）：↑ / ↓ 选择、← / → 在行内切换、A 执行、B 和菜单键关闭 */
const MENU: Table = { ...MOVES, confirm: { action: 'confirm' }, back: { action: 'back' }, menu: { action: 'menu' } }
/** YouTube 菜单、对话框（9.5） */
const POPUP: Table = { ...MOVES, confirm: { action: 'confirm' }, back: { action: 'back' }, select: { action: 'switch-window' } }
/** 设置 modal 等客户端弹层（9.5） */
const CLIENT_LAYER: Table = {
  ...MOVES,
  left: { action: 'option-prev', repeat: REPEAT_MOVE },
  right: { action: 'option-next', repeat: REPEAT_MOVE },
  confirm: { action: 'confirm' },
  back: { action: 'back' },
  lb: { action: 'tab-prev' },
  rb: { action: 'tab-next' },
  select: { action: 'switch-window' },
}

/**
 * 页面 × 场景 → 按键 → 动作。查找顺序见 SCENE_FALLBACK：场景的表里没有的键，按顺序在后面的表里找，
 * 表里列的是和上一级不同的部分（gamepad 9）
 */
export const GAMEPAD_MAP: Record<GamepadPage, Partial<Record<GamepadScene, Table>>> = {
  main: {
    menu: MENU,
    'client-layer': CLIENT_LAYER,
    popup: POPUP,
    shorts: SHORTS,
    'shorts-page': SHORTS_PAGE,
    page: {
      ...COMMON,
      x: { action: 'card-menu' },
      y: { action: 'search' },
      lb: { action: 'page-up' },
      rb: { action: 'page-down' },
    },
  },
  player: {
    menu: MENU,
    popup: POPUP,
    fill: {
      left: { action: 'key:seek-back-5', repeat: REPEAT_SEEK },
      right: { action: 'key:seek-forward-5', repeat: REPEAT_SEEK },
      up: { action: 'key:volume-up', repeat: REPEAT_VOLUME },
      down: { action: 'key:volume-down', repeat: REPEAT_VOLUME },
      confirm: { action: 'key:play-pause' },
    },
    shorts: SHORTS,
    'shorts-page': SHORTS_PAGE,
    page: {
      ...COMMON,
      x: { action: 'key:play-pause' },
      y: { action: 'key:fullscreen' },
      lt: { action: 'key:seek-back-10', repeat: REPEAT_SEEK },
      rt: { action: 'key:seek-forward-10', repeat: REPEAT_SEEK },
      lb: { action: 'key:previous' },
      rb: { action: 'key:next' },
    },
  },
  // 内置浏览器（9.6）：站外网页里没有客户端代码，只能滚动它和操作壳页 header 上的按钮；没有手柄菜单
  browser: {
    page: {
      left: { action: 'move-left', repeat: REPEAT_MOVE },
      right: { action: 'move-right', repeat: REPEAT_MOVE },
      up: { action: 'scroll-up', repeat: REPEAT_MOVE },
      down: { action: 'scroll-down', repeat: REPEAT_MOVE },
      confirm: { action: 'confirm' },
      back: { action: 'back' },
      lb: { action: 'browser-back' },
      rb: { action: 'browser-forward' },
      select: { action: 'switch-window' },
    },
  },
}

/** 场景的表里没有的键，按这个顺序继续找。菜单、弹层不往下找：打开着弹层时其它键不操作后面的页面 */
export const SCENE_FALLBACK: Record<GamepadScene, readonly GamepadScene[]> = {
  menu: [],
  'client-layer': [],
  popup: [],
  fill: ['page'],
  shorts: ['shorts-page', 'page'],
  'shorts-page': ['page'],
  page: [],
}

export function bindingFor(page: GamepadPage, scene: GamepadScene, button: PadButton): Binding | null {
  const tables = GAMEPAD_MAP[page]
  for (const s of [scene, ...SCENE_FALLBACK[scene]]) {
    const hit = tables[s]?.[button]
    if (hit) return hit
  }
  return null
}

/** 全部动作，单元测试检查映射表里的动作都在这里 */
export const GAMEPAD_ACTIONS: readonly GamepadAction[] = [
  'move-up',
  'move-down',
  'move-left',
  'move-right',
  ...(Object.keys(GAMEPAD_KEYS) as GamepadKey[]).map((k) => `key:${k}` as const),
  'confirm',
  'back',
  'menu',
  'switch-window',
  'card-menu',
  'search',
  'page-up',
  'page-down',
  'scroll-up',
  'scroll-down',
  'browser-back',
  'browser-forward',
  'tab-prev',
  'tab-next',
  'option-prev',
  'option-next',
]

/** 动作是可信按键时返回按键名 */
export function actionKey(action: GamepadAction): GamepadKey | null {
  return action.startsWith('key:') ? (action.slice(4) as GamepadKey) : null
}

/** gamepad:state：主进程告诉页面自己是不是响应页面，以及确认键位置（gamepad 6.2） */
export interface GamepadState {
  active: boolean
  confirm: GamepadConfirm
}

/** 假手柄（gamepad 16.2，只在未打包时由主进程发送）：按钮值 0~1、轴 -1~1，null 表示断开 */
export type GamepadDevPad = { buttons: number[]; axes: number[] } | null

/** 假手柄的状态换成 RawPad；index 用 1000，不和真实手柄冲突 */
export function devPadToRaw(p: NonNullable<GamepadDevPad>): RawPad {
  const buttons = Array.from({ length: 17 }, (_, i) => {
    const v = Number(p.buttons[i] ?? 0)
    const value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0
    return { pressed: value >= 0.5, value }
  })
  const axes = Array.from({ length: 4 }, (_, i) => {
    const v = Number(p.axes[i] ?? 0)
    return Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0
  })
  return { index: 1000, mapping: 'standard', buttons, axes }
}

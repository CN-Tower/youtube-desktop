import { app, BrowserWindow, type WebContents } from 'electron'
import { GAMEPAD_KEYS, INPUT_RATE_LIMIT, parseGamepadInput, type GamepadDevPad, type GamepadState } from '../shared/gamepad'
import type { Role } from '../shared/ipc'
import { frontRole } from '../shared/window-switch'
import { appState } from './app-state'
import { IS_DEV } from './env'
import { push, roleOf, type Caller } from './ipc-router'
import { log } from './log'
import { settings } from './settings'
import type { BrowserHost } from './windows/browser-host'
import { getMainWindow, mainContents, onMainCoveredChange } from './windows/main-window'
import type { PlayerHost } from './windows/player-host'

/**
 * 手柄的主进程部分（specs/2026-12-17-gamepad.md 第 6、10.2 节）：
 * - 算出唯一的"响应页面"（前台窗口里最上面显示的页面），用 gamepad:state 推送给 main、player、browser 三个页面；
 * - 校验 gamepad:input，用 sendInputEvent 发成可信输入。
 * 读手柄、找目标、画焦点框都在页面里，这里不读 YouTube DOM。
 */
export interface GamepadHooks {
  player(): PlayerHost | null
  browser(): BrowserHost | null
}

let hooks: GamepadHooks | null = null
/** 未打包时自动化脚本用来指定"前台窗口"：YTDC_INACTIVE 的窗口不抢前台，没有窗口有焦点。undefined 表示用真实的焦点 */
let devFocus: BrowserWindow | null | undefined
let lastResponder = ''
let scheduled = false

function focusedWindow(): BrowserWindow | null {
  if (devFocus !== undefined) return devFocus && !devFocus.isDestroyed() ? devFocus : null
  return BrowserWindow.getFocusedWindow()
}

function alive(wc: WebContents | null | undefined): WebContents | null {
  return wc && !wc.isDestroyed() ? wc : null
}

/** 响应页面和它的角色（gamepad 6.1） */
function resolve(): { wc: WebContents; role: Role } | null {
  if (!hooks || !settings().get().gamepad.enabled || appState.hiddenByBossKey) return null
  const win = focusedWindow()
  if (!win) return null
  const player = hooks.player()
  const browser = hooks.browser()
  const main = getMainWindow()
  const pick = (role: Role) => {
    const wc = alive(role === 'main' ? mainContents() : role === 'player' ? player?.contents() : browser?.shellContents())
    return wc ? { wc, role } : null
  }
  if (win === main) {
    // 单窗口模式三个页面叠在主窗口上，和 B / Ctrl+Tab 一样按最上面显示的是哪个判断；悬浮窗算在主界面上
    if (player?.mode === 'single') return pick(frontRole({ browser: !!browser?.isShownInMain(), player: player.state.opened && player.state.shown }))
    return pick('main')
  }
  if (player?.mode === 'multi' && win === player.hostWindow()) return pick('player')
  if (browser?.mode === 'multi' && win === browser.hostWindow()) return pick('browser')
  // 登录窗口等其它窗口
  return null
}

/** 登记了 main、player、browser 角色的页面（最多 3 个） */
function pages(): WebContents[] {
  const list = [mainContents(), hooks?.player()?.contents(), hooks?.browser()?.shellContents()]
  const out: WebContents[] = []
  for (const wc of list) if (alive(wc) && !out.includes(wc!)) out.push(wc!)
  return out
}

function stateFor(wc: WebContents, responder: WebContents | null): GamepadState {
  return { active: wc === responder, confirm: settings().get().gamepad.confirm }
}

/**
 * 重新计算响应页面并推送给全部页面（gamepad 6.2）。漏发会导致两个页面同时响应或都不响应，所以全部推送，
 * 页面忽略和上次相同的状态。同一轮事件循环里的多次调用合并成一次（blur 紧接着 focus、视图叠放和状态推送一起变）
 */
export function refreshGamepad() {
  if (scheduled) return
  scheduled = true
  setImmediate(() => {
    scheduled = false
    const r = resolve()
    const key = r ? `${r.role}#${r.wc.id}` : 'none'
    if (key !== lastResponder) {
      lastResponder = key
      log.info(`[gamepad] responder ${r ? r.role : 'none'}`)
    }
    for (const wc of pages()) push(wc, 'gamepad:state', stateFor(wc, r?.wc ?? null))
  })
}

export function initGamepad(h: GamepadHooks) {
  hooks = h
  app.on('browser-window-focus', refreshGamepad)
  app.on('browser-window-blur', refreshGamepad)
  onMainCoveredChange(refreshGamepad)
  // 每个登记了角色的页面在 dom-ready 时都补发一次当前状态：页面重新加载、窗口模式切换后的新页面不会丢
  app.on('web-contents-created', (_e, wc) => {
    wc.on('dom-ready', () => {
      if (roleOf(wc)) refreshGamepad()
    })
  })
  refreshGamepad()
  if (IS_DEV) installDevHooks()
}

// ---- gamepad:input（gamepad 10.2）----

const rejectedOnce = new Map<number, Set<string>>()
const recent = new Map<number, number[]>()

function reject(wc: WebContents, why: string) {
  let set = rejectedOnce.get(wc.id)
  if (!set) {
    set = new Set()
    rejectedOnce.set(wc.id, set)
    wc.once('destroyed', () => rejectedOnce.delete(wc.id))
  }
  if (set.has(why)) return
  set.add(why)
  log.warn(`[gamepad] rejected input from ${roleOf(wc) ?? 'unknown'} wc#${wc.id}: ${why}`)
}

/** 每个页面每秒最多 INPUT_RATE_LIMIT 次，超出丢弃 */
function overRate(wc: WebContents) {
  const now = Date.now()
  let list = recent.get(wc.id)
  if (!list) {
    list = []
    recent.set(wc.id, list)
    wc.once('destroyed', () => recent.delete(wc.id))
  }
  while (list.length && now - list[0]! > 1000) list.shift()
  if (list.length >= INPUT_RATE_LIMIT) return true
  list.push(now)
  return false
}

/**
 * 只接受当前响应页面；坐标换算后要落在调用方自己的视图里；按键只接受白名单里的动作名，具体按键由这里决定。
 * 可信输入只发给调用方自己的 webContents，最坏情况等于用户在这个页面上点了一下或按了一个 YouTube 快捷键（gamepad 14）
 */
export function handleGamepadInput(payload: unknown, caller: Caller) {
  const { wc, role, host } = caller
  const parsed = parseGamepadInput(payload)
  if (!parsed.ok) return reject(wc, parsed.reason)
  if (resolve()?.wc !== wc) return reject(wc, 'not responder')
  if (overRate(wc)) return reject(wc, 'rate limit')
  const input = parsed.input
  if (input.type === 'wheel') {
    // 站外网页只接收滚轮，而且只能由壳页发起（gamepad 14）
    if (role !== 'browser') return reject(wc, 'wheel not allowed')
    hooks?.browser()?.scrollContent(input.dx, input.dy)
    return
  }
  if (input.type === 'key') {
    const spec = GAMEPAD_KEYS[input.key]
    const modifiers: ('shift')[] = spec.shift ? ['shift'] : []
    wc.sendInputEvent({ type: 'keyDown', keyCode: spec.keyCode, modifiers })
    if (spec.char) wc.sendInputEvent({ type: 'char', keyCode: spec.char, modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode: spec.keyCode, modifiers })
    return
  }
  // 响应页面都是铺满宿主窗口内容区的页面（主页面、铺满或小窗的播放页、壳页视图），视图大小就是内容区大小
  if (!host || host.isDestroyed()) return reject(wc, 'no host window')
  const { width, height } = host.getContentBounds()
  const zoom = wc.getZoomFactor()
  const x = Math.round(input.x * zoom)
  const y = Math.round(input.y * zoom)
  if (x < 0 || y < 0 || x > width || y > height) return reject(wc, 'point outside view')
  wc.sendInputEvent({ type: 'mouseMove', x, y })
  if (input.type === 'hover') return
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  // 清掉悬停状态：缩略图悬停效果、播放器控制栏不自动隐藏（gamepad 3.2 第 6 项，M0 确认）
  wc.sendInputEvent({ type: 'mouseLeave', x, y })
}

// ---- 假手柄（gamepad 16.2）----

/**
 * 未打包时挂在 globalThis 上，给 drive-player-page 的 scenario-gamepad.mjs 用：
 * - __ytdcGamepad(state)：假手柄的按钮和摇杆，发给全部页面（和真实手柄一样每个页面都能读到，只有响应页面轮询）；
 * - __ytdcGamepadFocus(role)：把某个页面所在的窗口当作前台窗口，null 为没有前台窗口，undefined 恢复真实焦点；
 * - __ytdcGamepadResponder()：当前响应页面的角色。
 */
function installDevHooks() {
  let devPad: GamepadDevPad = null
  const sendPad = (wc: WebContents) => push(wc, 'gamepad:dev-pad', devPad)
  app.on('web-contents-created', (_e, wc) => {
    wc.on('dom-ready', () => {
      if (devPad && roleOf(wc)) sendPad(wc)
    })
  })
  Object.assign(globalThis, {
    __ytdcGamepad: (state: GamepadDevPad) => {
      devPad = state && typeof state === 'object' ? { buttons: [...(state.buttons ?? [])], axes: [...(state.axes ?? [])] } : null
      for (const wc of pages()) sendPad(wc)
    },
    __ytdcGamepadFocus: (role: Role | null | undefined) => {
      if (role === undefined) devFocus = undefined
      else if (role === null) devFocus = null
      else if (role === 'main') devFocus = getMainWindow()
      else if (role === 'player') devFocus = hooks?.player()?.hostWindow() ?? null
      else devFocus = hooks?.browser()?.hostWindow() ?? null
      refreshGamepad()
    },
    __ytdcGamepadResponder: () => resolve()?.role ?? null,
  })
}

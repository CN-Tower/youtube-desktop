import {
  actionKey,
  bindingFor,
  devPadToRaw,
  GAMEPAD_KEYS,
  PadTracker,
  rightStick,
  scrollSpeed,
  type GamepadAction,
  type GamepadConfirm,
  type GamepadInput,
  type GamepadKey,
  type GamepadPage,
  type GamepadScene,
  type PadEvent,
  type RawPad,
} from '../../shared/gamepad'
import { nearest, pickNext, type NavDir } from '../../shared/spatial-nav'
import { isEditable } from '../shared/dom'
import { jsb } from '../shared/jsb'
import { SEL } from '../shared/selectors'
import gamepadCss from '../shared/css/gamepad.css?inline'
import { inLayer, topLayer, type Layer } from './layers'
import { createMenu, type MenuRow } from './menu'
import { createRing } from './ring'
import { canScroll, ensureVisible, scrollParent, scrollScreen } from './scroll'
import { inView, invalidateTargets, kindOf, rectOf, regionOf, scan, targetFor, usable, type Target } from './targets'

export { registerLayer, type ClientLayer } from './layers'
export type { MenuRow } from './menu'
export type { Target } from './targets'

/**
 * 各页面的场景判断和动作实现（specs/2026-12-17-gamepad.md 5.3）：main.ts / player.ts / browser.ts。
 * 菜单、弹层这两个场景由这里判断，profile 只管页面层的场景
 */
export interface GamepadProfile {
  page: GamepadPage
  /** 页面层的场景：fill（播放器铺满窗口）、shorts、shorts-page、page */
  scene(target: Element | null): GamepadScene
  /** 可视区上沿：固定 header 的下沿（gamepad 8.4） */
  visibleTop(): number
  /** 层都关了之后的返回键（gamepad 9.7） */
  back(ctl: GamepadController): void
  /** 页面层的初始目标（gamepad 8.6），不返回时取内容区里第一张可见的卡片 */
  initial?(targets: readonly Target[]): Target | null | undefined
  /** 页面特有的动作，返回 true 表示已处理 */
  action?(action: GamepadAction, ctl: GamepadController): boolean
  /** 手柄菜单的项；不提供时没有菜单（内置浏览器） */
  menuRows?(ctl: GamepadController): MenuRow[]
  /** 打开菜单前（播放页：先退出全屏或小窗） */
  beforeMenu?(): Promise<void> | void
  /** 发 YouTube 快捷键前（播放页：把 DOM 焦点给播放器） */
  beforeKey?(key: GamepadKey): void
  /** 发出快捷键之后（播放页：k 键没有切换播放状态时告警） */
  afterKey?(key: GamepadKey): void
  /** 右摇杆、↑ / ↓ 滚动（内置浏览器：滚动内容视图），返回 true 表示已处理 */
  scroll?(dx: number, dy: number): boolean
}

/** 给 profile 用的操作 */
export interface GamepadController {
  /** 当前焦点目标（焦点框隐藏时也记着） */
  target(): Element | null
  /** 把焦点框移到 el 上并显示 */
  focus(el: Element): void
  sendKey(key: GamepadKey): void
  click(x: number, y: number): void
  hover(x: number, y: number): void
  /** 元素中心（裁到视口里） */
  center(el: Element): { x: number; y: number }
  send(input: GamepadInput): void
}

/** 这么久以内匹配上的鼠标 / 按键事件是手柄自己发的可信输入，不算用户操作（gamepad 8.7） */
const EXPECT_MS = 300
/** 焦点框显示时检查导航层变化的间隔（弹层打开时焦点进去，关闭时回到原来的目标） */
const LAYER_CHECK_MS = 150

let started = false

export function initGamepad(profile: GamepadProfile) {
  if (started) return
  started = true
  jsb.insertCSS(gamepadCss)
  const tracker = new PadTracker()
  const ring = createRing()
  const menu = createMenu()
  let active = false
  let confirm: GamepadConfirm = 'south'
  let devPad: RawPad | null = null
  let polling = false
  let lastFrame = 0
  let lastLayerCheck = 0
  let scrollRest = { x: 0, y: 0 }

  /** 当前目标和它所在的层；上层打开时把下面的目标压栈，关闭后回到它（gamepad 8.1） */
  let current: Element | null = null
  let lastRect: ReturnType<typeof rectOf> | null = null
  let layerKey = 'page'
  const stack: { key: string; el: Element | null }[] = []

  // ---- 读手柄 ----

  const readPads = (): RawPad[] => {
    const out: RawPad[] = []
    let list: (Gamepad | null)[] = []
    try {
      list = navigator.getGamepads()
    } catch {
      // 页面不允许（理论上不会，gamepad 3.1 第 1 项）
    }
    for (const g of list) if (g && g.connected && g.mapping === 'standard') out.push(g)
    if (devPad) out.push(devPad)
    return out
  }

  const startPoll = () => {
    if (polling || !active) return
    polling = true
    lastFrame = 0
    requestAnimationFrame(frame)
  }

  const frame = (now: number) => {
    if (!active) {
      polling = false
      return
    }
    const pads = readPads()
    if (!pads.length) {
      // 全部断开：回到"等待手柄"，gamepadconnected 时再开始（gamepad 6.3）
      polling = false
      tracker.reset()
      return
    }
    const dt = lastFrame ? Math.min(now - lastFrame, 50) : 16
    lastFrame = now
    for (const ev of tracker.update(pads, now, (b) => bindingFor(profile.page, sceneNow(), b)?.repeat)) handle(ev)
    const stick = rightStick(pads)
    if (stick.x || stick.y) stickScroll(stick, dt)
    else scrollRest = { x: 0, y: 0 }
    if (ring.visible && now - lastLayerCheck > LAYER_CHECK_MS) {
      lastLayerCheck = now
      followLayer()
    }
    requestAnimationFrame(frame)
  }

  const setActive = (next: boolean) => {
    if (next === active) return
    active = next
    if (next) {
      // 成为响应页面时先记基线：当时按着的键要先松开（按选择键切过来时不会再切一次，gamepad 6.3）
      tracker.baseline(readPads())
      startPoll()
    } else {
      tracker.reset()
      ring.hide()
      menu.close()
    }
  }

  jsb.on('gamepad:state', (s) => {
    if (!s) return
    confirm = s.confirm === 'east' ? 'east' : 'south'
    tracker.setConfirm(confirm)
    setActive(!!s.active)
  })
  // 假手柄（gamepad 16.2）：只在未打包时由主进程发送，当作一个标准布局手柄和 getGamepads() 的结果合并
  jsb.on('gamepad:dev-pad', (p) => {
    devPad = p && typeof p === 'object' ? devPadToRaw(p) : null
    if (devPad) startPoll()
  })
  // 手柄第一次出现就是因为用户按了键：不记基线，这一下要处理（gamepad 6.3）
  window.addEventListener('gamepadconnected', (e) => {
    const g = (e as GamepadEvent).gamepad
    jsb.log('info', `[gamepad] connected (${navigator.getGamepads().filter(Boolean).length} pad(s), ${g.mapping === 'standard' ? 'standard' : 'non-standard'} layout)`)
    startPoll()
  })

  // ---- 场景和层 ----

  function sceneNow(): GamepadScene {
    const layer = topLayer()
    if (layer.kind === 'menu') return 'menu'
    if (layer.kind === 'client') return 'client-layer'
    if (layer.kind === 'popup') return 'popup'
    return profile.scene(valid(current, layer) ? current : null)
  }

  function valid(el: Element | null, layer: Layer): el is Element {
    return !!el && inLayer(layer, el) && usable(el)
  }

  /**
   * 导航层变化：打开了上层时记下下面的目标，关闭后回到它。返回是否变了
   */
  function syncLayer(layer: Layer): boolean {
    if (layer.key === layerKey) return false
    invalidateTargets()
    const back = stack.findIndex((s) => s.key === layer.key)
    if (back >= 0) {
      // 回到下面的层
      current = stack[back]!.el
      stack.length = back
    } else {
      stack.push({ key: layerKey, el: current })
      current = null
    }
    layerKey = layer.key
    return true
  }

  /** 焦点框显示时跟着层走：弹层打开后选中它的初始目标，关闭后回到原来的目标 */
  function followLayer() {
    const layer = topLayer()
    if (!syncLayer(layer)) return
    if (valid(current, layer)) select(current)
    else {
      const t = initialTarget(layer, scan(layer))
      if (t) select(t.el)
      else ring.hide()
    }
  }

  function initialTarget(layer: Layer, targets: readonly Target[]): Target | null {
    const top = layer.kind === 'page' ? profile.visibleTop() : 0
    const visible = targets.filter((t) => inView(t.rect, top))
    if (layer.kind === 'menu') {
      const first = menu.first()
      return (first && targetFor(first, targets)) || targets[0] || null
    }
    if (layer.kind === 'client') {
      const el = layer.layer.initial?.()
      return (el && targetFor(el, targets)) || visible[0] || targets[0] || null
    }
    if (layer.kind === 'popup') return visible[0] || targets[0] || null
    const custom = profile.initial?.(targets)
    if (custom) return custom
    const content = visible.filter((t) => t.region === 'content')
    return content.find((t) => t.kind === 'card') || content[0] || visible[0] || targets[0] || null
  }

  function select(el: Element, scroll = true) {
    current = el
    lastRect = rectOf(el)
    ring.show(el)
    if (scroll) ensureVisible(el, topLayer().kind === 'page' ? profile.visibleTop() : 0)
  }

  /**
   * 焦点框没显示、目标丢了、目标被右摇杆滚出了可视区时，这一下只显示不移动（gamepad 8.6）。
   * 返回 true 表示这一下已经用掉
   */
  function reveal(layer: Layer, targets: readonly Target[]): boolean {
    const top = layer.kind === 'page' ? profile.visibleTop() : 0
    if (valid(current, layer)) {
      const r = rectOf(current)
      if (inView(r, top)) {
        if (ring.visible) return false
        select(current)
        return true
      }
      // 目标滚出了可视区：从可视区里离它最近的目标开始
      const visible = targets.filter((t) => inView(t.rect, top))
      const i = nearest({ x: r.x + r.w / 2, y: Math.min(Math.max(r.y + r.h / 2, top), innerHeight) }, visible)
      if (i >= 0) {
        select(visible[i]!.el)
        return true
      }
    }
    // 目标被 YouTube 重新渲染掉了：取离它最后位置最近的候选
    if (current && lastRect && ring.visible && layer.kind === 'page') {
      const i = nearest({ x: lastRect.x + lastRect.w / 2, y: lastRect.y + lastRect.h / 2 }, targets)
      if (i >= 0) {
        select(targets[i]!.el)
        return true
      }
    }
    const t = initialTarget(layer, targets)
    if (t) select(t.el)
    return true
  }

  // ---- 动作 ----

  function move(dir: NavDir) {
    const layer = topLayer()
    syncLayer(layer)
    const targets = scan(layer)
    if (reveal(layer, targets)) return
    const from = current!
    const others = targets.filter((t) => t.el !== from)
    const screen = layer.kind === 'page' ? innerHeight - profile.visibleTop() : innerHeight
    const i = pickNext(rectOf(from), dir, others, regionOf(from), screen)
    if (i >= 0) return select(others[i]!.el)
    // 到头了：页面还能滚就先滚一屏，300ms 后重新扫描。首页、搜索结果是滚动加载的（gamepad 8.4）
    if (dir !== 'up' && dir !== 'down') return
    const step = dir === 'down' ? 1 : -1
    const container = scrollParent(from)
    if (!canScroll(container, step)) return
    scrollScreen(container, step, layer.kind === 'page' ? profile.visibleTop() : 0, 1)
    setTimeout(() => {
      if (current !== from || !ring.visible) return
      invalidateTargets()
      const again = scan(topLayer()).filter((t) => t.el !== from)
      const j = pickNext(rectOf(from), dir, again, regionOf(from), screen)
      if (j >= 0) select(again[j]!.el)
    }, 300)
  }

  /** 翻页（主界面 LB / RB）：滚动可视区高度的 85%，焦点移到新可视区里离原位置最近的目标 */
  function page(dir: 1 | -1) {
    const layer = topLayer()
    syncLayer(layer)
    const top = profile.visibleTop()
    const from = valid(current, layer) ? rectOf(current) : null
    const point = from ? { x: from.x + from.w / 2, y: from.y + from.h / 2 } : { x: innerWidth / 2, y: (top + innerHeight) / 2 }
    scrollScreen(scrollParent(valid(current, layer) ? current : null), dir, top, 0.85)
    setTimeout(() => {
      invalidateTargets()
      const visible = scan(topLayer()).filter((t) => inView(t.rect, top))
      const i = nearest(point, visible)
      if (i >= 0) select(visible[i]!.el, false)
    }, 400)
  }

  function center(el: Element) {
    const r = el.getBoundingClientRect()
    const top = topLayer().kind === 'page' ? profile.visibleTop() : 0
    const l = Math.max(r.left, 0)
    const rr = Math.min(r.right, innerWidth)
    const t = Math.max(r.top, top)
    const b = Math.min(r.bottom, innerHeight)
    return { x: Math.round(rr > l ? (l + rr) / 2 : r.left + r.width / 2), y: Math.round(b > t ? (t + b) / 2 : r.top + r.height / 2) }
  }

  function doConfirm() {
    const layer = topLayer()
    syncLayer(layer)
    const targets = scan(layer)
    // 焦点框没显示时不点看不见的目标：先显示
    if (!ring.visible || !valid(current, layer)) return void reveal(layer, targets)
    const el = current!
    if (layer.kind === 'menu') {
      menu.activate(el)
      return
    }
    const kind = kindOf(el)
    if (kind === 'player') return ctl.sendKey('play-pause')
    if (kind === 'card') {
      const link = el.querySelector(SEL.gamepadCardLink) ?? el.querySelector('a[href]')
      const hit = link && link.getBoundingClientRect().width > 0 ? link : el
      const p = center(hit)
      return ctl.click(p.x, p.y)
    }
    // 下拉框只聚焦：点击会弹出系统原生菜单，手柄操作不了，用 ← / → 换选项（gamepad 9.5）
    if (el instanceof HTMLSelectElement) return el.focus()
    const p = center(el)
    ctl.click(p.x, p.y)
  }

  function doBack() {
    if (menu.isOpen()) {
      menu.close()
      return
    }
    const layer = topLayer()
    if (layer.kind === 'client') {
      layer.layer.close()
      followLayer()
      return
    }
    if (layer.kind === 'popup') return ctl.sendKey('escape')
    profile.back(ctl)
  }

  async function toggleMenu() {
    if (menu.isOpen()) return menu.close()
    if (!profile.menuRows) return
    await profile.beforeMenu?.()
    if (!active) return
    const rows = profile.menuRows(ctl)
    if (!rows.length) return
    syncLayer(topLayer())
    menu.open(rows, confirm)
    syncLayer(topLayer())
    const first = menu.first()
    if (first) select(first, false)
  }
  menu.onClose(() => {
    if (!ring.visible) return
    const layer = topLayer()
    syncLayer(layer)
    if (valid(current, layer)) select(current, false)
    else ring.hide()
  })

  function changeOption(dir: 1 | -1): boolean {
    const el = current
    if (!ring.visible || !(el instanceof HTMLSelectElement) || !valid(el, topLayer())) return false
    const next = el.selectedIndex + dir
    if (next < 0 || next >= el.options.length) return true
    el.selectedIndex = next
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }

  function run(action: GamepadAction) {
    if (profile.action?.(action, ctl)) return
    const key = actionKey(action)
    if (key) return ctl.sendKey(key)
    switch (action) {
      case 'move-up':
      case 'move-down':
      case 'move-left':
      case 'move-right':
        return move(action.slice(5) as NavDir)
      case 'option-prev':
        if (!changeOption(-1)) move('left')
        return
      case 'option-next':
        if (!changeOption(1)) move('right')
        return
      case 'confirm':
        return doConfirm()
      case 'back':
        return doBack()
      case 'menu':
        return void toggleMenu()
      case 'switch-window':
        return jsb.send('window:switch')
      case 'page-up':
        return page(-1)
      case 'page-down':
        return page(1)
      case 'scroll-up':
        return void profile.scroll?.(0, -120)
      case 'scroll-down':
        return void profile.scroll?.(0, 120)
      case 'browser-back':
        return jsb.send('browser:back')
      case 'browser-forward':
        return jsb.send('browser:forward')
      case 'tab-prev':
      case 'tab-next': {
        const layer = topLayer()
        if (layer.kind !== 'client') return
        const tab = layer.layer.switchTab?.(action === 'tab-next' ? 1 : -1)
        if (tab) requestAnimationFrame(() => select(tab, false))
        return
      }
    }
  }

  function handle(ev: PadEvent) {
    if (ev.kind === 'release') return
    const binding = bindingFor(profile.page, sceneNow(), ev.button)
    if (binding) run(binding.action)
  }

  /** 右摇杆：滚动焦点目标所在的可滚动区域，没有目标时滚整个页面。滚动不移动焦点（gamepad 8.4） */
  function stickScroll(stick: { x: number; y: number }, dt: number) {
    scrollRest.x += (scrollSpeed(stick.x) * dt) / 1000
    scrollRest.y += (scrollSpeed(stick.y) * dt) / 1000
    const dx = Math.trunc(scrollRest.x)
    const dy = Math.trunc(scrollRest.y)
    if (!dx && !dy) return
    scrollRest.x -= dx
    scrollRest.y -= dy
    if (profile.scroll?.(dx, dy)) return
    const layer = topLayer()
    if (layer.kind === 'menu') return
    const container = scrollParent(valid(current, layer) ? current : null)
    container.scrollBy({ left: dx, top: dy, behavior: 'instant' })
  }

  // ---- 和键盘鼠标共存（gamepad 8.7）----

  const expected: ({ kind: 'point'; x: number; y: number; until: number } | { kind: 'key'; key: string; until: number })[] = []
  const expect = (e: (typeof expected)[number]) => {
    const now = performance.now()
    for (let i = expected.length - 1; i >= 0; i--) if (expected[i]!.until < now) expected.splice(i, 1)
    expected.push(e)
  }
  const matched = (fn: (e: (typeof expected)[number]) => boolean) => {
    const now = performance.now()
    return expected.some((e) => e.until >= now && fn(e))
  }
  let lastPointer: { x: number; y: number } | null = null
  const userInput = () => {
    if (ring.visible) ring.hide()
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!e.isTrusted) return
      const p = { x: e.clientX, y: e.clientY }
      const prev = lastPointer
      lastPointer = p
      // 滚动、重新布局时 Chromium 会在原位置补发 mousemove：位移不超过 2px 的不算用户动了鼠标
      if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) <= 2) return
      if (matched((x) => x.kind === 'point' && Math.abs(x.x - p.x) <= 3 && Math.abs(x.y - p.y) <= 3)) return
      userInput()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted) return
      if (matched((x) => x.kind === 'key' && x.key === e.key)) return
      userInput()
    },
    true,
  )

  // YouTube 站内跳转后重新选初始目标，焦点框保持当前的显示状态（gamepad 8.6）
  document.addEventListener('yt-navigate-finish', () => {
    current = null
    lastRect = null
    stack.length = 0
    layerKey = 'page'
    invalidateTargets()
    if (!ring.visible) return
    ring.hide()
    setTimeout(() => {
      if (!active) return
      const layer = topLayer()
      syncLayer(layer)
      const t = initialTarget(layer, scan(layer))
      if (t) select(t.el)
    }, 600)
  })

  const send = (input: GamepadInput) => jsb.send('gamepad:input', input)
  const ctl: GamepadController = {
    target: () => current,
    focus: (el) => {
      syncLayer(topLayer())
      select(el)
    },
    sendKey(key) {
      // 焦点在输入框里时先让它失焦，否则 k 之类的字母会被打进输入框（gamepad 8.7）
      const focused = document.activeElement
      if (key !== 'escape' && focused instanceof HTMLElement && isEditable(focused)) focused.blur()
      profile.beforeKey?.(key)
      expect({ kind: 'key', key: GAMEPAD_KEYS[key].domKey, until: performance.now() + EXPECT_MS })
      send({ type: 'key', key })
      profile.afterKey?.(key)
    },
    click(x, y) {
      expect({ kind: 'point', x, y, until: performance.now() + EXPECT_MS })
      send({ type: 'click', x, y })
    },
    hover(x, y) {
      expect({ kind: 'point', x, y, until: performance.now() + EXPECT_MS })
      send({ type: 'hover', x, y })
    },
    center,
    send,
  }
}

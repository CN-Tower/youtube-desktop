import { app, screen, webContents, type Input, type Point, type Rectangle, type WebContents } from 'electron'
import { ZOOM_STEPS, isZoomPercent, type ZoomPercent } from '../shared/settings'
import type { ZoomTip } from '../shared/ipc'
import { IS_MAC } from './env'
import { push, roleOf } from './ipc-router'
import { log } from './log'
import { settings } from './settings'

/**
 * 窗口缩放（docs 17.7）：全局统一比例，作用于主窗口、播放窗口 / 播放视图和登录窗口。
 * 用 Chromium 的页面缩放（webContents.setZoomFactor），不改页面 CSS；页面 CSS 视口变为窗口 DIP / 比例。
 * 按 DIP 写死、对应页面 CSS 尺寸的数值（窗口最小尺寸、macOS 交通灯位置）由调用方用本文件的函数换算。
 */

let percent: ZoomPercent = 100
const tracked = new WeakSet<WebContents>()
const listeners = new Set<() => void>()
/** 提示目标：内置浏览器的网页视图没有 preload，提示改发到同一窗口的壳页面（docs 17.8） */
const tipTargets = new WeakMap<WebContents, WebContents>()
let started = false

/** 登记某个页面的缩放提示改由另一个页面显示（target 为 null 时取消） */
export function setZoomTipTarget(origin: WebContents, target: WebContents | null) {
  if (target && !target.isDestroyed()) tipTargets.set(origin, target)
  else tipTargets.delete(origin)
}

export function zoomPercent(): ZoomPercent {
  return percent
}

export function zoomFactor(): number {
  return percent / 100
}

/** 最小尺寸向上取整，保证页面 CSS 尺寸不小于设计值 */
export function scaleMinByZoom(value: number) {
  return Math.ceil(value * zoomFactor() - 0.001)
}

/**
 * 按比例换算窗口最小尺寸，按所在屏幕工作区收窄（不小于 100% 时的值）：
 * 放大后窗口最小尺寸也不会超出屏幕，代价是页面的 CSS 视口小于设计值（docs 17.7）。
 */
export function scaleMinSize(width: number, height: number, bounds?: Rectangle): [number, number] {
  const area = (bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()).workAreaSize
  const clamp = (value: number, base: number, limit: number) => Math.min(value, Math.max(limit, base))
  return [clamp(scaleMinByZoom(width), width, area.width), clamp(scaleMinByZoom(height), height, area.height)]
}

/**
 * macOS 交通灯按 DIP 定位，页面 header 按 CSS 缩放：以按钮组（约 52×14）的中心为基准换算，
 * 放大时保持在 header 中垂直居中、随预留区域右移；缩小时水平位置不变，由页面按 DIP 下限预留空间（docs 17.7）。
 */
export function scaleTrafficLight(pos: Point): Point {
  const z = zoomFactor()
  return {
    x: z > 1 ? Math.round((pos.x + 26) * z - 26) : pos.x,
    y: Math.max(4, Math.round((pos.y + 7) * z - 7)),
  }
}

/** 缩放比例应用后（窗口最小尺寸、交通灯由宿主窗口重新计算） */
export function onZoomApplied(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * 启动时读取保存的比例，并接管之后所有 webContents（窗口、WebContentsView）的缩放校正和快捷键。
 * 必须在创建窗口前调用，窗口创建参数里的最小尺寸、交通灯位置才按当前比例。
 */
export function initZoom() {
  if (started) return
  started = true
  percent = settings().get().zoom
  app.on('web-contents-created', (_e, wc) => register(wc))
  for (const wc of webContents.getAllWebContents()) register(wc)
  settings().onChange((next, prev) => {
    if (next.zoom !== prev.zoom) applyZoom(next.zoom)
  })
  log.info(`[zoom] init ${percent}%`)
}

/** 设置 modal 修改比例（settings:set 已在 settings 服务里保存，这里只应用） */
export function applyZoom(scale: ZoomPercent) {
  if (!isZoomPercent(scale)) return
  percent = scale
  for (const wc of webContents.getAllWebContents()) {
    if (!tracked.has(wc)) register(wc)
    else sync(wc)
  }
  for (const wc of webContents.getAllWebContents()) {
    if (roleOf(wc)) push(wc, 'zoom:changed', percent)
  }
  for (const fn of listeners) {
    try {
      fn()
    } catch (e) {
      log.error('[zoom] listener failed', e)
    }
  }
  log.info(`[zoom] ${scale}%`)
}

export type ZoomDirection = 1 | -1 | 0

/**
 * 放大 / 缩小一档、恢复 100%。由快捷键、应用菜单和设置页调用；
 * origin 是按下快捷键的页面，变化或到达上下限时在它上面显示提示。
 */
export function stepZoom(direction: ZoomDirection, origin?: WebContents) {
  const current = percent
  let target: ZoomPercent = current
  let limit: ZoomTip['limit']
  if (direction === 0) {
    target = 100
  } else {
    const next = ZOOM_STEPS[(ZOOM_STEPS as readonly number[]).indexOf(current) + direction]
    if (next === undefined) limit = direction > 0 ? 'max' : 'min'
    else target = next
  }
  if (target !== current) settings().set({ zoom: target })
  const tip = origin ? (tipTargets.get(origin) ?? origin) : null
  if (tip && !tip.isDestroyed()) push(tip, 'zoom:tip', { scale: target, limit })
  return target
}

/** 需要设置缩放的页面：窗口、WebContentsView，不含开发者工具 */
function isManaged(wc: WebContents) {
  if (wc.isDestroyed()) return false
  const type = wc.getType()
  if (type !== 'window' && type !== 'browserView' && type !== 'webview') return false
  return !wc.getURL().startsWith('devtools://')
}

function register(wc: WebContents) {
  if (tracked.has(wc)) return
  tracked.add(wc)
  wc.on('did-navigate', () => sync(wc))
  wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
    if (isMainFrame) sync(wc)
  })
  // 设置页录制老板键的组合键时按键已被截获（defaultPrevented，boss-key 9.3），不再缩放
  wc.on('before-input-event', (e, input) => {
    if (!e.defaultPrevented && handleShortcut(wc, input)) e.preventDefault()
  })
  sync(wc)
}

/** 导航后 Chromium 可能恢复 host 的记录值，校正为当前比例 */
function sync(wc: WebContents) {
  if (!isManaged(wc)) return
  const z = zoomFactor()
  if (Math.abs(wc.getZoomFactor() - z) > 0.001) wc.setZoomFactor(z)
}

/** Ctrl（macOS 为 Cmd）+ = / - / 0；同时匹配 key 和 code，兼容非美式键盘、Shift 组合和小键盘 */
function shortcutDirection({ key, code, shift }: Input): ZoomDirection | null {
  if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return 1
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return -1
  if (!shift && (key === '0' || code === 'Digit0' || code === 'Numpad0')) return 0
  return null
}

function handleShortcut(wc: WebContents, input: Input) {
  if (input.type !== 'keyDown' || input.alt || input.isComposing) return false
  // macOS 只认 Cmd，其它平台只认 Ctrl
  const isModifier = IS_MAC ? input.meta && !input.control : input.control && !input.meta
  if (!isModifier || !isManaged(wc)) return false
  const direction = shortcutDirection(input)
  if (direction === null) return false
  // 长按不连续缩放；输入框里也生效（这些组合在输入框里没有作用）
  if (!input.isAutoRepeat) stepZoom(direction, wc)
  return true
}

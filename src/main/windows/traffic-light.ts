import type { BrowserWindow, Point } from 'electron'
import { IS_MAC, UI_MAC } from '../env'
import { scaleTrafficLight } from '../zoom'

/**
 * macOS 26 起交通灯变大（M0 第 3 项，macOS 27.0.1 截图量像素）：
 * - 圆点直径约 14pt、圆心间距 23pt，三个按钮从左边缘到右边缘约 60pt（之前为 12pt、20pt、52pt）；
 * - 圆心 = trafficLightPosition.y + 6.5pt（之前按 16pt 高的按钮框居中，圆心 = y + 8pt）。
 * 两种样式分别给位置，保证圆心与 header 中线对齐。
 */
const MAC_MAJOR = IS_MAC ? Number(process.getSystemVersion().split('.')[0]) || 0 : 0
const LARGE_BUTTONS = MAC_MAJOR >= 26

/** 三个按钮的总宽（pt），preload 用它计算让位宽度 */
export const TRAFFIC_LIGHT_WIDTH = LARGE_BUTTONS ? 60 : 52

/**
 * 主窗口：56px header；x 与 YouTube #container 的 16px 左内边距对齐（docs 7.3）。
 * y 按用户要求固定为 28（2026-12-05），不再随按钮大小区分。
 */
export const MAIN_TRAFFIC_LIGHT: Point = { x: 16, y: 28 }
/** 播放页：48px header（docs 8.1）。圆心落在 24pt。 */
export const PLAYER_TRAFFIC_LIGHT: Point = { x: 12, y: LARGE_BUTTONS ? 17 : 16 }
/** 内置浏览器：同样是 48px header（docs 17.8）。 */
export const BROWSER_TRAFFIC_LIGHT: Point = { x: 12, y: LARGE_BUTTONS ? 17 : 16 }

/** 每个窗口当前应有的交通灯位置 */
const positions = new WeakMap<BrowserWindow, Point>()

/** 创建窗口时登记初始位置（与 trafficLightPosition 一致） */
export function initTrafficLight(win: BrowserWindow, pos: Point) {
  positions.set(win, pos)
}

export function setTrafficLight(win: BrowserWindow, pos: Point) {
  positions.set(win, pos)
  applyPosition(win)
}

/** 窗口缩放变化后按新比例重新摆放交通灯 */
export function reapplyTrafficLight(win: BrowserWindow) {
  applyPosition(win)
}

function applyPosition(win: BrowserWindow) {
  if (!IS_MAC || win.isDestroyed()) return
  const pos = positions.get(win)
  if (pos) win.setWindowButtonPosition(scaleTrafficLight(pos))
}

/**
 * 显示 / 隐藏交通灯。实测 Electron 45 的 setWindowButtonVisibility(true) 会把交通灯放回系统默认位置，
 * 所以显示后重新设置一次位置（17.5）。
 */
export function setTrafficLightVisible(win: BrowserWindow, visible: boolean) {
  if (!IS_MAC || win.isDestroyed()) return
  // 开发时用 YTDC_UI_PLATFORM=win32 在 mac 上预览 Windows 布局，交通灯一直隐藏
  const show = UI_MAC ? visible : false
  win.setWindowButtonVisibility(show)
  if (show) applyPosition(win)
}

import { ARG_PLATFORM, ARG_TL_WIDTH, type Platform } from '../../shared/ipc'

/** 平台由主进程通过 additionalArguments 传入（开发时可在 mac 上预览 Windows 布局） */
export const PLATFORM: Platform = (() => {
  const arg = process.argv.find((a) => a.startsWith(ARG_PLATFORM))
  const v = arg?.slice(ARG_PLATFORM.length)
  if (v === 'darwin' || v === 'win32' || v === 'linux') return v
  return process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'win32' : 'linux'
})()

export const IS_MAC_UI = PLATFORM === 'darwin'
/** 自绘三键：Windows（Linux 同样处理） */
export const HAS_WINDOW_CONTROLS = PLATFORM !== 'darwin'

/** macOS 交通灯总宽（macOS 26 起 60pt，之前 52pt），由主进程按系统版本传入 */
export const TRAFFIC_LIGHT_WIDTH: number = (() => {
  const v = Number(process.argv.find((a) => a.startsWith(ARG_TL_WIDTH))?.slice(ARG_TL_WIDTH.length))
  return Number.isFinite(v) && v > 0 && v < 200 ? v : 52
})()

/** 交通灯宽度变量，和平台样式一起在 preload 顶层注入 */
export const PLATFORM_CSS = `html.ytdc-mac { --ytdc-tl-width: ${TRAFFIC_LIGHT_WIDTH}px; }`

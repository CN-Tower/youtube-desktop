import { app, type BrowserWindow } from 'electron'
import type { Platform } from '../shared/ipc'

/** 是否为开发环境（未打包）。开发专用的环境变量只在这里生效。 */
export const IS_DEV = !app.isPackaged
export const IS_MAC = process.platform === 'darwin'
export const IS_WIN = process.platform === 'win32'

/**
 * 注入 UI 使用的平台。开发时可用 YTDC_UI_PLATFORM=win32 在 mac 上预览 Windows 的 header 布局
 * （只影响页面注入的 UI，窗口行为仍按真实平台）。
 */
export const UI_PLATFORM: Platform = (() => {
  const fake = IS_DEV ? process.env.YTDC_UI_PLATFORM : undefined
  if (fake === 'darwin' || fake === 'win32' || fake === 'linux') return fake
  return process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux'
})()
export const UI_MAC = UI_PLATFORM === 'darwin'

/**
 * 开发时 YTDC_INACTIVE=1：窗口一律 showInactive，不调用 focus，不抢前台。
 * 用于在别人正在使用电脑时跑自动化验证（测试实例只通过 CDP 操作）。
 */
export const INACTIVE = IS_DEV && process.env.YTDC_INACTIVE === '1'

/** 显示并聚焦窗口（INACTIVE 时只显示） */
export function presentWindow(win: BrowserWindow) {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  if (INACTIVE) {
    if (!win.isVisible()) win.showInactive()
    return
  }
  win.show()
  win.focus()
}

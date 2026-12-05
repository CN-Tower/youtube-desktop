import { join } from 'node:path'
import { app, Menu, Tray } from 'electron'
import { translate } from '../shared/i18n'
import { settings } from './settings'
import { showMainWindow } from './windows/main-window'

let tray: Tray | null = null

/**
 * 托盘图标在 src/main/assets/img，构建时复制到 app/main/assets（electron.vite.config.ts 的 copyMainAssets）。
 * macOS 文件名以 Template 结尾，系统按模板图处理，跟随菜单栏深浅色；同名 @2x 文件由 Electron 自动用于高分屏。
 */
function iconPath() {
  const name = process.platform === 'darwin' ? 'MacTemplate.png' : 'WinTemplate.png'
  return join(import.meta.dirname, 'assets/img', name)
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: translate(settings().get().language, 'showMainWindow'), click: () => showMainWindow() },
    { type: 'separator' },
    { label: translate(settings().get().language, 'quitClient'), click: () => app.quit() },
  ])
}

/** 设置"关闭主窗口时 = 隐藏到托盘"后创建托盘图标（Windows 通知区域 / macOS 菜单栏，docs 11.1） */
export function ensureTray() {
  if (tray) return
  // 直接传路径：resize() 会丢掉 @2x 版本和模板标记
  tray = new Tray(iconPath())
  tray.setToolTip(app.name)
  tray.setContextMenu(trayMenu())
  tray.on('click', () => showMainWindow())
}

/** 语言切换后更新托盘菜单 */
export function refreshTray() {
  tray?.setContextMenu(trayMenu())
}

export function destroyTray() {
  tray?.destroy()
  tray = null
}

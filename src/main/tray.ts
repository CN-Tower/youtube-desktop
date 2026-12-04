import { join } from 'node:path'
import { app, Menu, nativeImage, Tray } from 'electron'
import { translate } from '../shared/i18n'
import { settings } from './settings'
import { showMainWindow } from './windows/main-window'

let tray: Tray | null = null

function iconPath() {
  return app.isPackaged ? join(process.resourcesPath, 'tray.png') : join(import.meta.dirname, '../../build/tray.png')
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
  const image = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 })
  tray = new Tray(image)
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

import { join } from 'node:path'
import { app, Menu, nativeImage, Tray } from 'electron'
import { showMainWindow } from './windows/main-window'

let tray: Tray | null = null

function iconPath() {
  return app.isPackaged ? join(process.resourcesPath, 'tray.png') : join(import.meta.dirname, '../../build/tray.png')
}

/** 设置"关闭主窗口时 = 隐藏到托盘"后创建托盘图标（Windows 通知区域 / macOS 菜单栏，docs 11.1） */
export function ensureTray() {
  if (tray) return
  const image = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 })
  tray = new Tray(image)
  tray.setToolTip(app.name)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主界面', click: () => showMainWindow() },
      { type: 'separator' },
      { label: '退出客户端', click: () => app.quit() },
    ]),
  )
  tray.on('click', () => showMainWindow())
}

export function destroyTray() {
  tray?.destroy()
  tray = null
}

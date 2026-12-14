import { join } from 'node:path'
import { app, Menu, Tray } from 'electron'
import { translate } from '../shared/i18n'
import { IS_MAC } from './env'
import { log } from './log'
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

/**
 * 创建托盘图标（macOS 菜单栏 / Windows 通知区域 / Linux 系统托盘，docs 9.6）。
 * 三端都在启动时创建并常驻，与"关闭主窗口时"设置无关：随时能找到主界面和退出入口。
 */
export function ensureTray(): boolean {
  if (tray) return true
  try {
    // 直接传路径：resize() 会丢掉 @2x 版本和模板标记
    tray = new Tray(iconPath())
  } catch (e) {
    // 图标缺失等情况下不能拖垮启动：调用方按 false 处理（例如关闭窗口时不隐藏，避免窗口藏起来后找不回来）
    log.error('[tray] create failed:', (e as Error).message)
    return false
  }
  log.info(`[tray] created (${process.platform})`)
  tray.setToolTip(app.name)
  if (IS_MAC) {
    // macOS 设置了 setContextMenu 后点击图标就会弹出菜单，不会触发 click：不设置，点击直接打开主窗口；
    // 右键、Ctrl+点击时再弹出菜单（每次重新生成，文案跟随当前语言）
    tray.on('right-click', () => tray?.popUpContextMenu(trayMenu()))
    tray.on('click', (e) => {
      if (e.ctrlKey) tray?.popUpContextMenu(trayMenu())
      else showMainWindow()
    })
  } else {
    // Windows：左键打开主窗口，右键弹出菜单
    tray.setContextMenu(trayMenu())
    tray.on('click', () => showMainWindow())
  }
  return true
}

/** 语言切换后更新托盘菜单（macOS 的菜单在弹出时生成，不需要更新） */
export function refreshTray() {
  if (!IS_MAC) tray?.setContextMenu(trayMenu())
}

export function destroyTray() {
  tray?.destroy()
  tray = null
}

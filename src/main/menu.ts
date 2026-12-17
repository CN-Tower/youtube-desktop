import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { translate, type MessageKey } from '../shared/i18n'
import { devToolsEnabled, toggleDevTools } from './devtools'
import { IS_MAC } from './env'
import { push } from './ipc-router'
import { settings } from './settings'
import { getMainWindow, reloadMain, showMainWindow } from './windows/main-window'
import { stepZoom } from './zoom'

let openDownloads: () => void = () => {}

/** "窗口 → 下载"（⌘⇧J，download 10.2）的处理函数，由 index.ts 在创建下载服务后设置 */
export function setOpenDownloadsHandler(fn: () => void) {
  openDownloads = fn
}

/**
 * 应用菜单。macOS 的后退 / 前进 / 刷新快捷键放在这里（Cmd+[、Cmd+]、Cmd+R，docs 7.5）；
 * 同时提供 macOS 输入框需要的编辑菜单。Windows 不显示菜单栏，快捷键在 before-input-event 里处理。
 */
export function buildMenu() {
  if (!IS_MAC) {
    Menu.setApplicationMenu(null)
    return
  }
  const lang = settings().get().language
  const t = (text: MessageKey) => translate(lang, text)
  const withName = (text: MessageKey) => translate(lang, text, { name: app.name })
  const mainNav = (fn: (wc: Electron.WebContents) => void) => () => {
    const win = getMainWindow()
    if (win && BrowserWindow.getFocusedWindow() === win) fn(win.webContents)
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: withName('menuAbout') },
        { type: 'separator' },
        {
          label: t('menuSettings'),
          accelerator: 'Cmd+,',
          click: () => {
            showMainWindow()
            push(getMainWindow()?.webContents, 'settings:open', { tab: 'general' })
          },
        },
        { type: 'separator' },
        { role: 'hide', label: withName('menuHide') },
        { role: 'hideOthers', label: t('menuHideOthers') },
        { role: 'unhide', label: t('menuShowAll') },
        { type: 'separator' },
        { role: 'quit', label: withName('menuQuit') },
      ],
    },
    {
      label: t('menuEdit'),
      submenu: [
        { role: 'undo', label: t('menuUndo') },
        { role: 'redo', label: t('menuRedo') },
        { type: 'separator' },
        { role: 'cut', label: t('menuCut') },
        { role: 'copy', label: t('menuCopy') },
        { role: 'paste', label: t('menuPaste') },
        { role: 'selectAll', label: t('menuSelectAll') },
      ],
    },
    {
      label: t('menuNavigation'),
      submenu: [
        {
          label: t('back'),
          accelerator: 'Cmd+[',
          click: mainNav((wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack()),
        },
        {
          label: t('forward'),
          accelerator: 'Cmd+]',
          click: mainNav((wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward()),
        },
        {
          label: t('reload'),
          accelerator: 'Cmd+R',
          click: mainNav(() => reloadMain()),
        },
      ],
    },
    {
      label: t('menuView'),
      submenu: [
        // 只显示快捷键，实际按键由 zoom 模块的 before-input-event 处理，避免触发两次（docs 17.7）
        { label: t('menuActualSize'), accelerator: 'CmdOrCtrl+0', registerAccelerator: false, click: () => stepZoom(0) },
        { label: t('menuZoomIn'), accelerator: 'CmdOrCtrl+=', registerAccelerator: false, click: () => stepZoom(1) },
        { label: t('menuZoomOut'), accelerator: 'CmdOrCtrl+-', registerAccelerator: false, click: () => stepZoom(-1) },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('menuToggleFullScreen') },
        // 开发模式（docs 17.10）：作用于当前聚焦的页面（单窗口模式下可能是播放视图），按键由 devtools 模块处理
        ...(devToolsEnabled()
          ? ([
              { type: 'separator' },
              { label: t('menuDeveloperTools'), accelerator: 'Alt+Cmd+I', registerAccelerator: false, click: () => toggleDevTools() },
            ] as MenuItemConstructorOptions[])
          : []),
      ],
    },
    {
      label: t('menuWindow'),
      submenu: [
        { role: 'minimize', label: t('minimize') },
        { role: 'zoom', label: t('menuZoom') },
        { role: 'close', label: t('menuCloseWindow') },
        { type: 'separator' },
        { label: t('menuMainWindow'), click: () => showMainWindow() },
        // 与 Chrome 打开下载页的快捷键一致
        { label: t('menuDownloads'), accelerator: 'Cmd+Shift+J', click: () => openDownloads() },
        { role: 'front', label: t('menuBringAllToFront') },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

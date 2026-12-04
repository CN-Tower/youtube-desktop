import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { IS_DEV, IS_MAC } from './env'
import { push } from './ipc-router'
import { getMainWindow, reloadMain, showMainWindow } from './windows/main-window'

/**
 * 应用菜单。macOS 的后退 / 前进 / 刷新快捷键放在这里（Cmd+[、Cmd+]、Cmd+R，docs 7.5）；
 * 同时提供 macOS 输入框需要的编辑菜单。Windows 不显示菜单栏，快捷键在 before-input-event 里处理。
 */
export function buildMenu() {
  if (!IS_MAC) {
    Menu.setApplicationMenu(null)
    return
  }
  const mainNav = (fn: (wc: Electron.WebContents) => void) => () => {
    const win = getMainWindow()
    if (win && BrowserWindow.getFocusedWindow() === win) fn(win.webContents)
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: `关于 ${app.name}` },
        { type: 'separator' },
        {
          label: '设置…',
          accelerator: 'Cmd+,',
          click: () => {
            showMainWindow()
            push(getMainWindow()?.webContents, 'settings:open', { tab: 'general' })
          },
        },
        { type: 'separator' },
        { role: 'hide', label: `隐藏 ${app.name}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: `退出 ${app.name}` },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '导航',
      submenu: [
        {
          label: '后退',
          accelerator: 'Cmd+[',
          click: mainNav((wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack()),
        },
        {
          label: '前进',
          accelerator: 'Cmd+]',
          click: mainNav((wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward()),
        },
        {
          label: '刷新',
          accelerator: 'Cmd+R',
          click: mainNav(() => reloadMain()),
        },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
        ...(IS_DEV ? ([{ type: 'separator' }, { role: 'toggleDevTools', label: '开发者工具' }] as MenuItemConstructorOptions[]) : []),
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭窗口' },
        { type: 'separator' },
        { label: '主界面', accelerator: 'Cmd+0', click: () => showMainWindow() },
        { role: 'front', label: '前置全部窗口' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// 由 run.mjs 用 `-r` 在主进程代码之前加载（用法见同目录 SKILL.md）。
// Tray 没有"列出全部实例"的 API，只能在创建时记下来：tray.ts 创建后立刻调用 setToolTip，在这里截获实例。
// 菜单：macOS 在 right-click 时 popUpContextMenu（打桩后不真的弹出，不占用屏幕），
// Windows / Linux 创建和切换语言时 setContextMenu（照常设置，只是记下来）。
// shell.openPath / app.relaunch / app.exit 打桩成只记录调用：不弹 Finder 窗口，也不会真的重启出一个脱离 Playwright 的进程。
const { Tray, shell, app } = require('electron')

const state = { trays: [], menus: [], opened: [], relaunch: 0, exit: [] }
globalThis.__trayProbe = state

const setToolTip = Tray.prototype.setToolTip
Tray.prototype.setToolTip = function (text) {
  state.trays.push(this)
  return setToolTip.call(this, text)
}
Tray.prototype.popUpContextMenu = function (menu) {
  state.menus.push(menu)
}
const setContextMenu = Tray.prototype.setContextMenu
Tray.prototype.setContextMenu = function (menu) {
  if (menu) state.menus.push(menu)
  return setContextMenu.call(this, menu)
}
shell.openPath = async (p) => {
  state.opened.push(p)
  return ''
}
app.relaunch = () => {
  state.relaunch++
}
app.exit = (code) => {
  state.exit.push(code)
}

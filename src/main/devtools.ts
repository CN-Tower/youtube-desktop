import { webContents, type Input, type WebContents } from 'electron'
import { IS_DEV, IS_MAC } from './env'

let devModeApplied = false

/** 开发模式（docs 17.10）：启动时读取一次设置，修改后重启生效 */
export function initDevMode(devMode: boolean) {
  devModeApplied = devMode
}

/** 本次启动实际应用的开发模式；和设置里的当前值不同时需要重启 */
export function isDevModeApplied() {
  return devModeApplied
}

/** 开发环境（未打包）始终可以打开开发者工具 */
export function devToolsEnabled() {
  return IS_DEV || devModeApplied
}

/** F12；macOS 为 ⌥⌘I，其它平台为 Ctrl+Shift+I。字母按 code 判断：macOS 按住 Option 时 key 是别的字符 */
function isToggleKey(input: Input) {
  if (input.type !== 'keyDown' || input.isAutoRepeat) return false
  if (input.key === 'F12') return !input.control && !input.meta && !input.alt && !input.shift
  if (input.code !== 'KeyI') return false
  return IS_MAC ? input.meta && input.alt && !input.control && !input.shift : input.control && input.shift && !input.alt && !input.meta
}

/** 打开 / 关闭开发者工具。用独立窗口：主窗口、播放页是无边框窗口，单窗口模式的页面是 WebContentsView，停靠显示会挤压页面 */
export function toggleDevTools(wc: WebContents | null = webContents.getFocusedWebContents()) {
  if (!devToolsEnabled() || !wc || wc.isDestroyed()) return
  // 开发者工具窗口自己按快捷键时，不再打开"开发者工具的开发者工具"
  if (wc.getURL().startsWith('devtools://')) return
  if (wc.isDevToolsOpened()) wc.closeDevTools()
  else wc.openDevTools({ mode: 'detach' })
}

/** 在每个 webContents 上处理快捷键（app 的 web-contents-created 里调用），开发模式关闭时不注册 */
export function attachDevToolsShortcut(wc: WebContents) {
  if (!devToolsEnabled()) return
  wc.on('before-input-event', (e, input) => {
    // defaultPrevented：设置页正在录制老板键的组合键（boss-key 9.3）
    if (e.defaultPrevented || !isToggleKey(input)) return
    e.preventDefault()
    toggleDevTools(wc)
  })
}

import { app } from 'electron'
import { log } from './log'

/**
 * 开机自启（docs 11.1）：开发模式下不注册，否则会把 Electron 二进制本身写进登录项；
 * 打包后通过 app.setLoginItemSettings 注册当前应用。
 */
export function configureLoginItem(enabled: boolean) {
  if (!app.isPackaged) {
    log.info(`[autostart] ${enabled ? 'enable' : 'disable'} skipped in dev`)
    return
  }
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
    log.info(`[autostart] ${enabled ? 'enabled' : 'disabled'}`)
  } catch (e) {
    log.warn('[autostart] failed:', (e as Error).message)
  }
}

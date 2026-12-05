import { join } from 'node:path'
import { app } from 'electron'
import log from 'electron-log/main'

/** 日志目录：userData/logs */
export function logDir() {
  return join(app.getPath('userData'), 'logs')
}

/** 日志写到 userData/logs/main.log（docs 13.6）。不记录 Cookie、账号信息和完整请求头。 */
export function initLog() {
  log.transports.file.resolvePathFn = () => join(logDir(), 'main.log')
  log.transports.file.maxSize = 5 * 1024 * 1024
  log.transports.console.level = app.isPackaged ? 'warn' : 'info'
  log.errorHandler.startCatching({ showDialog: false })
}

export { log }

import { ipcRenderer } from 'electron'
import type { InvokeChannel, InvokeChannels, LogLevel, PushChannel, PushChannels, SendChannel, SendChannels } from '../../shared/ipc'

/** preload 侧的类型化 IPC。不向主世界暴露任何 API（docs 6.1）。 */
export function send<C extends SendChannel>(channel: C, ...payload: SendChannels[C] extends void ? [] : [SendChannels[C]]) {
  ipcRenderer.send(channel, ...payload)
}

export function invoke<C extends InvokeChannel>(
  channel: C,
  ...args: InvokeChannels[C]['args'] extends void ? [] : [InvokeChannels[C]['args']]
): Promise<InvokeChannels[C]['result']> {
  return ipcRenderer.invoke(channel, ...args)
}

export function on<C extends PushChannel>(channel: C, fn: (payload: PushChannels[C]) => void) {
  const listener = (_e: unknown, payload: PushChannels[C]) => {
    try {
      fn(payload)
    } catch (e) {
      logToMain('error', `${channel} handler failed: ${(e as Error)?.message}`)
    }
  }
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.off(channel, listener)
}

const logged = new Set<string>()

/** 选择器找不到节点等问题写到主进程日志（docs 13.6），同一条消息只发一次。不要传入账号信息。 */
export function logToMain(level: LogLevel, message: string) {
  if (logged.has(message)) return
  logged.add(message)
  if (level === 'error') console.error('[ytdc]', message)
  else console.warn('[ytdc]', message)
  ipcRenderer.send('app:log', { level, message })
}

import { contextBridge, ipcRenderer, webFrame } from 'electron'
import type { AdblockConfig } from '../shared/adblock'
import { isLanguage, DEFAULT_LANGUAGE } from '../shared/i18n'
import {
  ADBLOCK_CHANNEL,
  ARG_PLATFORM,
  ARG_TL_WIDTH,
  LANGUAGE_CHANNEL,
  THEME_CHANNEL,
  ZOOM_CHANNEL,
  type InvokeChannel,
  type InvokeChannels,
  type Platform,
  type PushChannel,
  type PushChannels,
  type Role,
  type SendChannel,
  type SendChannels,
} from '../shared/ipc'
import type { Jsb, JsbPlatform, MainWorldScript } from '../render/shared/jsb'

/** 平台参数由主进程通过 additionalArguments 传入（开发时可在 mac 上预览 Windows 布局） */
function readPlatform(): JsbPlatform {
  const arg = process.argv.find((a) => a.startsWith(ARG_PLATFORM))
  const v = arg?.slice(ARG_PLATFORM.length)
  const name: Platform = v === 'darwin' || v === 'win32' || v === 'linux' ? v : process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'win32' : 'linux'
  const tl = Number(process.argv.find((a) => a.startsWith(ARG_TL_WIDTH))?.slice(ARG_TL_WIDTH.length))
  const trafficLightWidth = Number.isFinite(tl) && tl > 0 && tl < 200 ? tl : 52
  const prefersDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
  let theme: 'dark' | 'light' = prefersDark ? 'dark' : 'light'
  try {
    const value = ipcRenderer.sendSync(THEME_CHANNEL)
    if (value === 'dark' || value === 'light') theme = value
  } catch {
    // 主进程尚未注册时按系统主题
  }
  let language = DEFAULT_LANGUAGE
  try {
    const value = ipcRenderer.sendSync(LANGUAGE_CHANNEL)
    if (isLanguage(value)) language = value
  } catch {
    // 主进程尚未注册时回退默认语言
  }
  let zoom = 100
  try {
    const value = Number(ipcRenderer.sendSync(ZOOM_CHANNEL))
    if (Number.isFinite(value) && value >= 50 && value <= 200) zoom = value
  } catch {
    // 主进程尚未注册时回退 100%
  }
  let adBlock: AdblockConfig = { enabled: false, debug: false }
  try {
    const value = ipcRenderer.sendSync(ADBLOCK_CHANNEL) as Partial<AdblockConfig> | null
    if (value && typeof value.enabled === 'boolean') adBlock = { enabled: value.enabled, debug: value.debug === true }
  } catch {
    // 主进程尚未注册时不屏蔽：读不到开关就保持页面原样
  }
  return {
    name,
    isMacUi: name === 'darwin',
    hasWindowControls: name !== 'darwin',
    trafficLightWidth,
    theme,
    language,
    zoom,
    adBlock,
    css: `html.ytdc-mac { --ytdc-tl-width: ${trafficLightWidth}px; }`,
  }
}

/**
 * preload 的全部职责：创建 IPC jsb 对象，交给 src/render 的页面代码使用。
 * 页面上的改动、YouTube 适配和设置 UI 都在 render 目录，不放在 preload。
 */
export function createJsb(role: Role): Jsb {
  function send<C extends SendChannel>(channel: C, ...payload: SendChannels[C] extends void ? [] : [SendChannels[C]]) {
    ipcRenderer.send(channel, ...payload)
  }

  function invoke<C extends InvokeChannel>(
    channel: C,
    ...args: InvokeChannels[C]['args'] extends void ? [] : [InvokeChannels[C]['args']]
  ): Promise<InvokeChannels[C]['result']> {
    return ipcRenderer.invoke(channel, ...args)
  }

  function on<C extends PushChannel>(channel: C, fn: (payload: PushChannels[C]) => void) {
    const listener = (_e: unknown, payload: PushChannels[C]) => {
      try {
        fn(payload)
      } catch (e) {
        ipcRenderer.send('app:log', { level: 'error', message: `${channel} handler failed: ${(e as Error)?.message}` })
      }
    }
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.off(channel, listener)
  }

  return {
    role,
    platform: readPlatform(),
    send,
    invoke,
    on,
    log(level, message) {
      ipcRenderer.send('app:log', { level, message })
    },
    insertCSS(css) {
      webFrame.insertCSS(css)
    },
    executeInMainWorld(script: MainWorldScript) {
      return contextBridge.executeInMainWorld(script)
    },
  }
}

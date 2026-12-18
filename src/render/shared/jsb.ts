import type { AdblockConfig } from '../../shared/adblock'
import type { Language } from '../../shared/i18n'
import type {
  InvokeChannel,
  InvokeChannels,
  LogLevel,
  Platform,
  PushChannel,
  PushChannels,
  Role,
  SendChannel,
  SendChannels,
} from '../../shared/ipc'

export interface JsbPlatform {
  name: Platform
  isMacUi: boolean
  hasWindowControls: boolean
  trafficLightWidth: number
  /** 页面加载时的主题（主界面主题；内置浏览器是播放窗口主题），本地页面按它取色 */
  theme: 'dark' | 'light'
  /** 页面加载时的客户端语言（切换语言后页面重新加载即生效） */
  language: Language
  /** 页面加载时的窗口缩放比例（百分比），首帧用于交通灯预留 */
  zoom: number
  /** 页面加载时的广告屏蔽开关（ad-block 4.3），切换后主进程重新加载页面 */
  adBlock: AdblockConfig
  /** 写入 --ytdc-tl-width 的样式 */
  css: string
}

export interface MainWorldScript {
  func: (...args: any[]) => any
  args?: any[]
}

/**
 * IPC 桥（jsb，docs 4.4）。由 src/preload 创建，只在这里声明类型；
 * 渲染进程通过 `jsb.send` / `jsb.invoke` / `jsb.on` 等方法和主进程交互，不直接依赖 electron。
 */
export interface Jsb {
  readonly role: Role
  readonly platform: JsbPlatform
  send<C extends SendChannel>(channel: C, ...payload: SendChannels[C] extends void ? [] : [SendChannels[C]]): void
  invoke<C extends InvokeChannel>(
    channel: C,
    ...args: InvokeChannels[C]['args'] extends void ? [] : [InvokeChannels[C]['args']]
  ): Promise<InvokeChannels[C]['result']>
  on<C extends PushChannel>(channel: C, fn: (payload: PushChannels[C]) => void): () => void
  log(level: LogLevel, message: string): void
  insertCSS(css: string): void
  /** contextBridge.executeInMainWorld：在主世界执行一次性脚本 */
  executeInMainWorld(script: MainWorldScript): unknown
}

let impl: Jsb | null = null

/** 由 preload 在页面脚本执行前调用 */
export function installJsb(next: Jsb) {
  impl = next
}

function current(): Jsb {
  if (!impl) throw new Error('[ytdc] jsb 尚未安装')
  return impl
}

/**
 * 渲染进程看到的 jsb 对象。preload 安装之前不做任何访问；
 * 安装后代理到真实的 IPC 实现，方法保持 this 绑定。
 */
export const jsb = new Proxy({} as Jsb, {
  get(_target, prop) {
    const target = current()
    const value = Reflect.get(target, prop, target)
    return typeof value === 'function' ? value.bind(target) : value
  },
})

const logged = new Set<string>()

/** 选择器找不到节点等问题写到主进程日志（docs 13.6），同一条消息只发一次。不要传入账号信息。 */
export function logToMain(level: LogLevel, message: string) {
  if (logged.has(message)) return
  logged.add(message)
  if (level === 'error') console.error('[ytdc]', message)
  else console.warn('[ytdc]', message)
  jsb.log(level, message)
}

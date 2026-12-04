import type { Role } from '../../shared/ipc'
import { jsb } from './jsb'

export interface HookMessage {
  __ytdc: string
  type: 'nav'
  url: string
  isVideo: boolean
}

/**
 * 主世界 hook（docs 7.8 第一层）：隔离世界读不到 yt-navigate 的 detail，监听装在主世界。
 * 主窗口拦截视频跳转，播放页拦截非视频跳转；拦截后用 postMessage 把地址交给隔离世界。
 * 必须在 YouTube 脚本执行前安装，所以在 preload 顶层调用。
 */
export function installNavHook(token: string, role: Role) {
  jsb.executeInMainWorld({
    // func 会被序列化后在主世界执行，不能引用外部变量，参数通过 args 传入
    func: (token: string, role: string) => {
      document.addEventListener(
        'yt-navigate',
        (e: Event) => {
          const ep = (e as CustomEvent).detail?.endpoint
          const url = ep?.commandMetadata?.webCommandMetadata?.url
          if (!url || typeof url !== 'string') return
          // 跳转目标是视频，并且地址也是播放页地址时才算视频；两者不一致时不拦截，交给第三层兜底，
          // 避免拦下来之后主进程按地址判断不是视频而丢掉这次点击
          const isVideo = !!(ep.watchEndpoint || ep.reelWatchEndpoint) && /^\/(watch\b|shorts\/|live\/)/.test(url)
          // Shorts 默认留在主窗口（7.14）：不要拦，让 YouTube 自己路由
          const isShorts = /^\/shorts\//.test(url)
          if (role === 'main' ? !isVideo || isShorts : isVideo || !url.startsWith('/')) return
          e.stopImmediatePropagation()
          e.preventDefault()
          window.postMessage({ __ytdc: token, type: 'nav', url, isVideo }, location.origin)
        },
        true,
      )
    },
    args: [token, role],
  })
}

/** 隔离世界接收 hook 消息：校验来源和 token */
export function onHookMessage(token: string, fn: (msg: HookMessage) => void) {
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return
    const d = e.data as HookMessage | null
    if (!d || d.__ytdc !== token || d.type !== 'nav' || typeof d.url !== 'string') return
    fn(d)
  })
}

export function randomToken() {
  const a = new Uint8Array(16)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** hook 给的是站内相对地址，补成绝对地址 */
export function absUrl(url: string) {
  try {
    return new URL(url, location.origin).toString()
  } catch {
    return ''
  }
}

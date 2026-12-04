import { classify, isShortsUrl } from '../../shared/urls'
import { absUrl, onHookMessage } from '../shared/main-world-hook'
import { jsb } from '../shared/jsb'

/**
 * 视频拦截的隔离世界部分（docs 7.8）：
 * - 第一层：接收主世界 hook 拦下的 yt-navigate 视频跳转；
 * - 第二层：不经过 YouTube 路由的普通链接。在 window 冒泡阶段检查，YouTube 自己路由的链接会先 preventDefault，
 *   这类交给第一层；没有被处理、即将整页跳转的视频链接在这里拦下。
 */
export function initVideoIntercept(token: string) {
  onHookMessage(token, (msg) => {
    if (!msg.isVideo) return
    const url = absUrl(msg.url)
    if (url && !isShortsUrl(url)) jsb.send('video:open', { url })
  })

  window.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return // 修饰键交给 setWindowOpenHandler
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a) return
    const c = classify(a.href)
    if (c.kind !== 'video' || isShortsUrl(c.url)) return
    e.preventDefault()
    e.stopPropagation()
    jsb.send('video:open', { url: c.url })
  })
}

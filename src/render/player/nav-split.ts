import { classify } from '../../shared/urls'
import { absUrl, onHookMessage } from '../shared/main-world-hook'
import { jsb } from '../shared/jsb'

/**
 * 播放页内的跳转分流（docs 8.7）：推荐视频、播放列表、自动连播在当前播放页切换；
 * 频道、话题、搜索等非视频页面交给主窗口，播放页继续播放。
 */
export function initNavSplit(token: string) {
  onHookMessage(token, (msg) => {
    if (msg.isVideo) return
    const url = absUrl(msg.url)
    if (url) jsb.send('main:open-url', { url })
  })

  // 不经过 YouTube 路由的普通站内链接（简介、评论里的链接）
  window.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a) return
    const c = classify(a.href)
    if (c.kind !== 'site' && c.kind !== 'login') return
    e.preventDefault()
    e.stopPropagation()
    jsb.send('main:open-url', { url: c.url })
  })
}

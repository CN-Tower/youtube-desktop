import { classify } from '../../shared/urls'
import { jsb } from '../shared/jsb'
import { SEL } from '../shared/selectors'

/**
 * 主窗口不播放（docs 7.9）：悬停预览已用 CSS 隐藏；任何 <video> 开始播放就暂停（媒体事件不冒泡，
 * 但捕获阶段能收到）；主进程另外把主窗口静音。频道首页预告片：点击画面时交给播放页。
 */
export function initMediaBlock() {
  const pause = (e: Event) => {
    // Shorts 默认在主窗口里播放（7.14），不要暂停；离开 Shorts 后恢复禁止播放
    if (location.pathname.startsWith('/shorts/')) return
    const v = e.target
    if (v instanceof HTMLMediaElement && !v.paused) v.pause()
  }
  document.addEventListener('play', pause, true)
  document.addEventListener('playing', pause, true)

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null
      const trailer = target?.closest?.(SEL.channelTrailer)
      if (!trailer) return
      // 只处理点在播放器画面上的点击，标题、简介里的链接照常走拦截
      if (!target?.closest('.html5-video-player')) return
      const link = trailer.querySelector<HTMLAnchorElement>('a[href*="/watch"]')
      const c = link ? classify(link.href) : null
      if (!c || c.kind !== 'video') return
      e.preventDefault()
      e.stopPropagation()
      jsb.send('video:open', { url: c.url })
    },
    true,
  )
}

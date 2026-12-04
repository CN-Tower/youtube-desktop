import { h, icon, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'

const SHORTS_PATH = /^\/shorts\/[\w-]{6,20}\/?$/

function onShortsPage() {
  return SHORTS_PATH.test(location.pathname)
}

/**
 * Shorts 默认在主窗口内浏览（7.14）；右上角 header 下方提供"在播放页中打开"入口。
 * 点击时暂停主窗口里的 Shorts（避免播放页打开后两边同时出声），再把当前地址交给播放页。
 */
export function initShortsOpen() {
  const label = t('openInPlayerPage')
  const btn = h(
    'button',
    { id: 'ytdc-shorts-open', type: 'button', title: t('openInPlayerPageHint'), 'aria-label': label, hidden: true },
    icon(ICONS.window, 16),
    h('span', {}, label),
  )

  const update = () => {
    btn.hidden = !onShortsPage()
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!onShortsPage()) return
    const video = document.querySelector<HTMLVideoElement>('#shorts-player video') ?? document.querySelector<HTMLVideoElement>('video')
    video?.pause()
    jsb.send('video:open', { url: location.href })
  })
  btn.addEventListener('dblclick', (e) => e.stopPropagation())
  btn.addEventListener('keydown', (e) => e.stopPropagation())

  whenRoot(() => {
    ;(document.body ?? document.documentElement).append(btn)
    update()
    document.addEventListener('yt-navigate-finish', update)
    window.addEventListener('popstate', update)
  })
}

import { h, icon, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'

/** 页面下滑超过这个距离后显示"回到顶部"（与主界面一致，docs 7.10） */
const TO_TOP_THRESHOLD = 100

/**
 * 播放页右下角"回到顶部"（docs 8.11）：页面下滑超过 100px 时显示，点击平滑回到顶部。
 * 小窗、悬浮窗、播放器全屏时由 player.css 隐藏。preload 顶层调用。
 */
export function initPlayerToTop() {
  const btn = h(
    'button',
    { class: 'ytdc-fixed-btn ytdc-fixed-to-top', type: 'button', title: t('backToTop'), 'aria-label': t('backToTop'), hidden: true },
    icon(ICONS.arrowUp, 20),
  )
  const box = h('div', { id: 'ytdc-fixed-buttons' }, btn)

  const update = () => {
    const top = window.scrollY || document.scrollingElement?.scrollTop || 0
    btn.hidden = top <= TO_TOP_THRESHOLD
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  })
  // 按钮属于客户端 UI，键盘焦点停在按钮上时不让 YouTube 处理空格、回车等快捷键
  btn.addEventListener('keydown', (e) => e.stopPropagation())

  whenRoot(() => {
    ;(document.body ?? document.documentElement).append(box)
    // 捕获阶段监听：YouTube 有些页面内容放在自己的滚动容器里
    window.addEventListener('scroll', update, { passive: true, capture: true })
    // 单页应用切换视频后滚动位置归零，不一定会触发 scroll
    document.addEventListener('yt-navigate-finish', update)
    update()
  })
}

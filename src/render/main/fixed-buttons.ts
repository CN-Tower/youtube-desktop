import type { BrowserMainState, PlayerMainState } from '../../shared/ipc'
import { h, icon, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'

/** 页面下滑超过这个距离后显示"回到顶部"（与参考项目一致） */
const TO_TOP_THRESHOLD = 100

/**
 * 主界面右下角的悬浮按钮（docs 7.10）：
 * - "打开浏览器"：内置浏览器窗口打开时显示，窗口图标，点击把浏览器窗口显示到前面；
 *   在"打开播放页"上方，播放页没有打开时下移到"打开播放页"的位置；
 * - "打开播放页"：播放页打开时显示，播放中的动态图标（音量条动画），点击把播放页显示到前面；
 *   固定在"刷新"按钮上方；
 * - "刷新"：始终显示，点击重新加载主窗口；页面加载中图标旋转，和 header 的刷新按钮一致；
 * - "回到顶部"：页面下滑超过 100px 时显示。
 *
 * "刷新"固定在"回到顶部"按钮上方，回到顶部隐藏时也不下移，避免滚动时按钮跳动。
 * preload 顶层调用。状态监听先注册，按钮节点等 `<html>` 出现后再挂上（7.2 第 4 步）。
 */
export function initFixedButtons() {
  const equalizer = h(
    'span',
    { class: 'ytdc-playing', 'aria-hidden': 'true' },
    h('i'),
    h('i'),
    h('i'),
  )
  const playerBtn = h(
    'button',
    { class: 'ytdc-fixed-btn ytdc-fixed-player', type: 'button', title: t('openPlayerPageShortcut'), 'aria-label': t('openPlayerPage'), hidden: true },
    equalizer,
  )
  const browserBtn = h(
    'button',
    { class: 'ytdc-fixed-btn ytdc-fixed-browser', type: 'button', title: t('openBrowser'), 'aria-label': t('openBrowser'), hidden: true },
    icon(ICONS.window, 20),
  )
  const reloadBtn = h(
    'button',
    { class: 'ytdc-fixed-btn ytdc-fixed-reload', type: 'button', title: t('reload'), 'aria-label': t('reload') },
    icon(ICONS.reload, 28),
  )
  const toTopBtn = h(
    'button',
    { class: 'ytdc-fixed-btn ytdc-fixed-to-top', type: 'button', title: t('backToTop'), 'aria-label': t('backToTop'), hidden: true },
    icon(ICONS.arrowUp, 28),
  )
  // DOM 顺序和从上到下的显示顺序一致（键盘 Tab 顺序）
  const box = h('div', { id: 'ytdc-fixed-buttons' }, browserBtn, playerBtn, reloadBtn, toTopBtn)

  let mainState: PlayerMainState = { opened: false }
  const applyMainState = (s: PlayerMainState) => {
    mainState = s
    playerBtn.hidden = !s.opened
  }
  let browserState: BrowserMainState = { opened: false }
  const applyBrowserState = (s: BrowserMainState) => {
    browserState = s
    browserBtn.hidden = !s.opened
  }

  const updateToTop = () => {
    const top = window.scrollY || document.scrollingElement?.scrollTop || 0
    toTopBtn.hidden = top <= TO_TOP_THRESHOLD
  }

  playerBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('player:open-page')
  })
  browserBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('browser:open-page')
  })
  toTopBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  })
  reloadBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('nav:reload')
  })
  // 按钮属于客户端 UI，键盘焦点停在按钮上时不让 YouTube 处理空格、回车等快捷键
  for (const btn of [browserBtn, playerBtn, reloadBtn, toTopBtn]) btn.addEventListener('keydown', (e) => e.stopPropagation())

  // 状态推送可能早于 <html> 出现，先记下，挂载后再应用
  jsb.on('player:main-state', applyMainState)
  jsb.on('browser:main-state', applyBrowserState)
  // 和 header 的刷新按钮一致：页面加载中图标旋转
  jsb.on('nav:state', (s) => reloadBtn.classList.toggle('ytdc-loading', s.loading))

  whenRoot(() => {
    ;(document.body ?? document.documentElement).append(box)
    applyMainState(mainState)
    applyBrowserState(browserState)
    // 捕获阶段监听：YouTube 有些页面内容放在自己的滚动容器里
    window.addEventListener('scroll', updateToTop, { passive: true, capture: true })
    // 单页应用切换页面后滚动位置归零，不一定会触发 scroll
    document.addEventListener('yt-navigate-finish', updateToTop)
    updateToTop()
  })
}

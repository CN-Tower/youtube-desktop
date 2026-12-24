import type { BrowserState } from '../../shared/ipc'
import { h, icon, iconButton, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { buildWindowControls } from '../shared/window-controls'
import controlsCss from '../shared/css/controls.css?inline'
import browserCss from '../shared/css/browser.css?inline'
import zoomTipCss from '../shared/css/zoom-tip.css?inline'
import { initZoom } from '../shared/zoom'
import { initZoomTip } from '../shared/zoom-tip'
import { initGamepad } from '../gamepad'
import { browserProfile } from '../gamepad/browser'

const TITLE_GAP = 80

/**
 * 内置浏览器壳页面（docs 17.8）：只负责 48px header。
 * 网页内容在单独的 WebContentsView 里，不加载这个 preload。
 */
export function startBrowserPage() {
  const platform = jsb.platform
  jsb.insertCSS(browserCss)
  jsb.insertCSS(zoomTipCss)
  jsb.insertCSS(platform.css)
  if (platform.hasWindowControls) jsb.insertCSS(controlsCss)

  const applyTheme = (theme: 'dark' | 'light') => {
    whenRoot(() => document.documentElement.toggleAttribute('dark', theme === 'dark'))
  }
  whenRoot(() => {
    document.documentElement.classList.add(platform.isMacUi ? 'ytdc-mac' : 'ytdc-win')
    document.documentElement.classList.add('ytdc-browser-shell')
  })
  applyTheme(platform.theme)
  initZoom()
  initZoomTip()
  // 手柄（specs/2026-12-17-gamepad.md 9.6）：header 上的按钮和网页滚动
  initGamepad(browserProfile())

  const home = h(
    'button',
    { class: 'ytdc-bh-home', type: 'button', title: t('backToMain'), 'aria-label': t('backToMain') },
    icon(ICONS.home, 22),
    t('backToMain'),
  )
  const close = iconButton({ cls: 'ytdc-bh-btn ytdc-bh-close', title: t('closeCurrentPage'), path: ICONS.close })
  const back = iconButton({ cls: 'ytdc-bh-btn ytdc-bh-nav', title: t('back'), path: ICONS.back })
  const forward = iconButton({ cls: 'ytdc-bh-btn ytdc-bh-nav', title: t('forward'), path: ICONS.forward })
  const reload = iconButton({ cls: 'ytdc-bh-btn ytdc-bh-nav', title: t('reload'), path: ICONS.reload })
  const external = iconButton({ cls: 'ytdc-bh-btn', title: t('openInDefaultBrowser'), path: ICONS.openInBrowser })
  const settings = iconButton({ cls: 'ytdc-bh-btn', title: t('clientSettings'), path: ICONS.settings })
  const title = h('div', { class: 'ytdc-bh-title' })

  const left = h('div', { class: 'ytdc-bh-left' }, home, close, back, forward, reload)
  const right = h('div', { class: 'ytdc-bh-right' }, external, settings)
  if (platform.hasWindowControls) right.append(h('div', { class: 'ytdc-bh-sep' }), buildWindowControls('inline'))
  const header = h('div', { id: 'ytdc-browser-header' }, left, title, right)

  const bind = (el: HTMLElement, fn: () => void) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      fn()
    })
  }
  bind(home, () => jsb.send('browser:go-main'))
  bind(close, () => jsb.send('browser:close'))
  bind(back, () => jsb.send('browser:back'))
  bind(forward, () => jsb.send('browser:forward'))
  bind(reload, () => jsb.send('browser:reload'))
  bind(external, () => jsb.send('browser:open-external'))
  bind(settings, () => jsb.send('browser:open-settings'))

  // 双击 header 空白处（macOS 按系统设置缩放或最小化）
  header.addEventListener('dblclick', (e) => {
    if (!platform.isMacUi) return
    if ((e.target as Element).closest('button, #ytdc-window-controls')) return
    jsb.send('window:titlebar-dblclick')
  })

  // 标题居中，宽度不能压到两侧按钮（左右各留 80px）
  const layoutTitle = () => {
    const w = header.clientWidth
    const leftEnd = left.offsetLeft + left.offsetWidth
    const rightStart = right.offsetLeft
    const side = Math.max(leftEnd, w - rightStart) + TITLE_GAP
    header.style.setProperty('--ytdc-title-side', `${Math.min(side, w / 2)}px`)
  }
  new ResizeObserver(layoutTitle).observe(header)

  const applyState = (s: BrowserState) => {
    back.disabled = !s.canGoBack
    forward.disabled = !s.canGoForward
    reload.classList.toggle('ytdc-loading', s.loading)
    const text = s.title || s.url
    title.textContent = text
    title.title = text
    document.documentElement.classList.toggle('ytdc-browser-embedded', s.embedded)
    requestAnimationFrame(layoutTitle)
  }

  jsb.on('browser:state', applyState)
  jsb.on('browser:theme', applyTheme)

  whenRoot(() => {
    ;(document.body ?? document.documentElement).append(header)
    layoutTitle()
  })
}

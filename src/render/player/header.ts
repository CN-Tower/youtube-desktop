import type { NavState, PlayerPageState } from '../../shared/ipc'
import { h, icon, iconButton } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { buildWindowControls } from '../shared/window-controls'

const TITLE_GAP = 80

/**
 * 播放页 48px header（docs 8.3）：左侧回到主界面、后退 / 前进 / 刷新（单窗口模式在"关闭当前页"右边），中间标题，右侧固定、小窗，Windows 再加三键。
 * extra 是固定按钮左边的按钮：YouTube 播放页为下载，本地播放页为在线观看（specs/2026-12-17-download-videos.md 9.1、11.3）。
 */
export function initPlayerHeader(opts: { extra?: HTMLElement[] } = {}) {
  const home = h('button', { class: 'ytdc-ph-home', type: 'button', title: t('backToMainShortcut'), 'aria-label': t('backToMain') }, icon(ICONS.home, 20), t('backToMain'))
  const closePage = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-close-page', title: t('closeCurrentPage'), path: ICONS.close, size: 20 })
  const back = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-nav', title: t('back'), path: ICONS.back, size: 20 })
  const forward = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-nav', title: t('forward'), path: ICONS.forward, size: 20 })
  const reload = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-nav', title: t('reload'), path: ICONS.reload, size: 20 })
  const pin = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-pin', title: t('pin'), path: ICONS.pin, size: 20 })
  const mini = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-mini', title: t('miniPlayerShortcut'), path: ICONS.mini, size: 20 })
  const settings = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-settings', title: t('clientSettings'), path: ICONS.settings, size: 20 })
  const title = h('div', { class: 'ytdc-ph-title' })
  const left = h('div', { class: 'ytdc-ph-left' }, home, closePage, back, forward, reload)
  const right = h('div', { class: 'ytdc-ph-right' }, ...(opts.extra ?? []), pin, mini, settings)
  if (jsb.platform.hasWindowControls) right.append(h('div', { class: 'ytdc-ph-sep' }), buildWindowControls('inline'))
  const header = h('div', { id: 'ytdc-player-header' }, left, title, right)

  const bind = (el: HTMLElement, fn: () => void) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      fn()
    })
  bind(home, () => jsb.send('player:go-main'))
  bind(closePage, () => jsb.send('player:close'))
  bind(back, () => jsb.send('nav:back'))
  bind(forward, () => jsb.send('nav:forward'))
  bind(reload, () => jsb.send('nav:reload'))
  bind(pin, () => jsb.send('player:toggle-pin'))
  bind(mini, () => jsb.send('player:enter-mini'))
  bind(settings, () => jsb.send('player:open-settings'))

  // 双击 header 空白处（macOS 按系统设置缩放或最小化，docs 7.6）
  header.addEventListener('dblclick', (e) => {
    if (!jsb.platform.isMacUi) return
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

  document.body.append(header)
  layoutTitle()

  let navState: NavState = { canGoBack: false, canGoForward: false, loading: true }
  const applyNavState = () => {
    back.disabled = !navState.canGoBack
    forward.disabled = !navState.canGoForward
    reload.classList.toggle('ytdc-loading', navState.loading)
  }
  jsb.on('nav:state', (s) => {
    navState = s
    applyNavState()
  })
  applyNavState()

  return {
    setTitle(text: string) {
      title.textContent = text
      title.title = text
    },
    setState(s: PlayerPageState) {
      pin.classList.toggle('ytdc-pinned', s.pinned)
      pin.classList.toggle('ytdc-active', s.pinned)
      const pinTitle = t(s.pinned ? 'unpin' : 'pin')
      pin.title = pinTitle
      pin.setAttribute('aria-label', pinTitle)
      pin.setAttribute('aria-pressed', String(s.pinned))
      requestAnimationFrame(layoutTitle)
    },
  }
}

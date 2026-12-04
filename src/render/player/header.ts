import type { PlayerPageState } from '../../shared/ipc'
import { h, icon, iconButton } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { buildWindowControls } from '../shared/window-controls'

const TITLE_GAP = 80

/**
 * 播放页 48px header（docs 8.3）：左侧回到主界面（单窗口模式多一个"关闭当前页"），中间标题，右侧固定、小窗，Windows 再加三键。
 */
export function initPlayerHeader() {
  const home = h('button', { class: 'ytdc-ph-home', type: 'button', title: t('backToMainShortcut'), 'aria-label': t('backToMain') }, icon(ICONS.home, 20), t('backToMain'))
  const closePage = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-close-page', title: t('closeCurrentPage'), path: ICONS.close, size: 20 })
  const pin = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-pin', title: t('pin'), path: ICONS.pin, size: 20 })
  const mini = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-mini', title: t('miniPlayerShortcut'), path: ICONS.mini, size: 20 })
  const settings = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-settings', title: t('clientSettings'), path: ICONS.settings, size: 20 })
  const title = h('div', { class: 'ytdc-ph-title' })
  const left = h('div', { class: 'ytdc-ph-left' }, home, closePage)
  const right = h('div', { class: 'ytdc-ph-right' }, pin, mini, settings)
  if (jsb.platform.hasWindowControls) right.append(h('div', { class: 'ytdc-ph-sep' }), buildWindowControls('inline'))
  const header = h('div', { id: 'ytdc-player-header' }, left, title, right)

  const bind = (el: HTMLElement, fn: () => void) =>
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      fn()
    })
  bind(home, () => jsb.send('player:go-main'))
  bind(closePage, () => jsb.send('player:close'))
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

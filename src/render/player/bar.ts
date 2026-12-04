import type { HoverState, PlayerPageState } from '../../shared/ipc'
import { h, iconButton } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { SEL } from '../shared/selectors'

/**
 * 小窗悬浮条（docs 8.6）与单窗口悬浮窗的顶部条（docs 9.4）：
 * - 小窗：回到主界面、标题、固定、退出小窗，Windows 再加关闭；鼠标位置由主进程轮询推送；
 * - 悬浮窗：标题、恢复、关闭；拖动时只向主进程报告阶段，位置由主进程按鼠标屏幕坐标计算。
 * 显示条件：鼠标在窗口内，并且 YouTube 控制栏可见（播放器没有 ytp-autohide）或鼠标在条上。
 */
export function initBar() {
  const home = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-mini-only', title: t('backToMainShortcut'), path: ICONS.home, size: 20 })
  const title = h('div', { class: 'ytdc-mb-title' })
  const pin = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-mini-only ytdc-mb-pin', title: t('pin'), path: ICONS.pin, size: 20 })
  const exit = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-mini-only', title: t('exitMiniPlayerShortcut'), path: ICONS.expand, size: 20 })
  const restore = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-float-only', title: t('restore'), path: ICONS.expand, size: 20 })
  const closeFloat = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-float-only', title: t('close'), path: ICONS.close, size: 20 })
  const closeWin = iconButton({ cls: 'ytdc-mb-btn ytdc-mb-win-only', title: t('close'), path: ICONS.close, size: 20 })
  const bar = h('div', { id: 'ytdc-mini-bar' }, home, title, pin, exit, restore, closeFloat, closeWin)

  const bind = (el: HTMLElement, fn: () => void) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      fn()
    })
    el.addEventListener('pointerdown', (e) => e.stopPropagation())
  }
  bind(home, () => jsb.send('player:go-main'))
  bind(pin, () => jsb.send('player:toggle-pin'))
  bind(exit, () => jsb.send('player:exit-mini'))
  bind(restore, () => jsb.send('player:restore'))
  bind(closeFloat, () => jsb.send('player:close'))
  bind(closeWin, () => jsb.send('window:close'))
  bar.addEventListener('dblclick', (e) => e.stopPropagation())

  let mode: 'none' | 'mini' | 'float' = 'none'
  let hover: HoverState = { inWindow: false, inBar: false }
  let controlsVisible = true
  let dragging = false
  let lastVisible: boolean | null = null

  const update = () => {
    let visible = false
    if (mode !== 'none') visible = dragging || (hover.inWindow && (controlsVisible || hover.inBar))
    bar.classList.toggle('ytdc-visible', visible)
    if (mode === 'mini' && visible !== lastVisible) jsb.send('player:bar-visible', visible)
    lastVisible = visible
  }

  // 跟随 YouTube 控制栏的显示状态
  let observedPlayer: Element | null = null
  const classMo = new MutationObserver(() => {
    controlsVisible = !observedPlayer?.classList.contains('ytp-autohide')
    update()
  })
  const observePlayer = (player: Element | null) => {
    if (player === observedPlayer) return
    classMo.disconnect()
    observedPlayer = player
    if (player) classMo.observe(player, { attributes: true, attributeFilter: ['class'] })
    controlsVisible = !player?.classList.contains('ytp-autohide')
  }

  // 悬浮窗：页面能收到鼠标事件（没有拖拽区域），直接用页面事件
  document.addEventListener('mousemove', (e) => {
    if (mode !== 'float') return
    hover = { inWindow: true, inBar: e.clientY < 48 }
    update()
  })
  document.documentElement.addEventListener('mouseleave', () => {
    if (mode !== 'float') return
    hover = { inWindow: false, inBar: false }
    update()
  })

  // 悬浮窗拖动（docs 9.4）：-webkit-app-region: drag 会拖动整个主窗口，改为 pointer 事件 + 主进程计算位置
  let down: { x: number; y: number; id: number } | null = null
  let raf = 0
  bar.addEventListener('pointerdown', (e) => {
    if (mode !== 'float' || e.button !== 0) return
    down = { x: e.screenX, y: e.screenY, id: e.pointerId }
    bar.setPointerCapture(e.pointerId)
  })
  bar.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return
    if (!dragging) {
      if (Math.hypot(e.screenX - down.x, e.screenY - down.y) < 3) return
      dragging = true
      document.documentElement.classList.add('ytdc-float-dragging')
      jsb.send('player:float-drag', { phase: 'start' })
      return
    }
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      if (dragging) jsb.send('player:float-drag', { phase: 'move' })
    })
  })
  const endDrag = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return
    down = null
    if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId)
    if (!dragging) return
    dragging = false
    document.documentElement.classList.remove('ytdc-float-dragging')
    jsb.send('player:float-drag', { phase: 'end' })
    update()
  }
  bar.addEventListener('pointerup', endDrag)
  bar.addEventListener('pointercancel', endDrag)

  document.body.append(bar)

  return {
    setTitle(text: string) {
      title.textContent = text
      title.title = text
    },
    setHover(h: HoverState) {
      if (mode !== 'mini') return
      hover = h
      update()
    },
    setState(s: PlayerPageState) {
      const next = s.mini ? 'mini' : s.float ? 'float' : 'none'
      if (next !== mode) {
        mode = next
        lastVisible = null
        hover = { inWindow: mode === 'float', inBar: false }
        observePlayer(document.querySelector('.ytdc-fill-player') ?? document.querySelector(SEL.player) ?? document.querySelector(SEL.shortsPlayer))
      }
      pin.classList.toggle('ytdc-pinned', s.pinned)
      pin.title = t(s.pinned ? 'unpin' : 'pin')
      update()
    },
  }
}

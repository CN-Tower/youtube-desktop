import type { ZoomTip } from '../../shared/ipc'
import { h, whenRoot } from './dom'
import { t } from './i18n'
import { jsb } from './jsb'

const DURATION = 1500

/** 在轻提示里显示一段文字，duration 毫秒后隐藏 */
export type ShowTip = (text: string, duration?: number) => void

/**
 * 快捷键调整缩放后的轻提示（docs 17.7）：窗口下方居中，连续按键时替换文案并重新计时，不叠加多条。
 * 主界面和播放页都挂载，提示显示在按下快捷键的页面上。
 * 返回的 ShowTip 给其它轻提示复用同一个元素（主界面的"版本已更新到 vx"，docs/updater-patch.md），同时只显示一条。
 */
export function initZoomTip(): ShowTip {
  const el = h('div', { id: 'ytdc-zoom-tip', role: 'status', 'aria-live': 'polite' })
  let timer = 0

  const showText: ShowTip = (text, duration = DURATION) => {
    el.textContent = text
    el.classList.add('ytdc-zoom-tip-visible')
    window.clearTimeout(timer)
    timer = window.setTimeout(() => el.classList.remove('ytdc-zoom-tip-visible'), duration)
  }

  const show = (tip: ZoomTip) =>
    showText(
      tip.limit === 'max'
        ? t('zoomTipMax')
        : tip.limit === 'min'
          ? t('zoomTipMin')
          : tip.scale === 100
            ? t('zoomTipDefault')
            : t('zoomTip', { scale: tip.scale }),
    )

  jsb.on('zoom:tip', show)
  whenRoot(() => (document.body ?? document.documentElement).append(el))
  return showText
}

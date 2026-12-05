import { h, strokeIcon } from './dom'
import { t } from './i18n'
import { ICONS } from './icons'
import { jsb } from './jsb'

/**
 * 三键图标尺寸（CSS px）。24 / 20 与 24×24 viewBox 的缩放比是 1 和 5/6：
 * 图形边缘和描边都落在整数像素上，1x 屏幕不会因为抗锯齿发虚（22px 是 11/12，线条会糊）。
 */
const ICON_SIZE = { fixed: 24, inline: 20 } as const

/** 描边宽度（按钮上的 CSS px）：线条和方框都用 2px；换算成 viewBox 单位后仍落在整数像素边界 */
const STROKE_PX = 2

/**
 * Windows 三键：主窗口挂在 body 下固定定位（variant 'fixed'），播放页 / 内置浏览器放进 header 右侧（variant 'inline'）。
 * 图形用描边 SVG，按钮尺寸、圆角和悬停底色跟随所在 header 的客户端按钮（docs 7.4）。
 * 最大化状态来自主进程推送的 window:state。
 */
export function buildWindowControls(variant: 'fixed' | 'inline') {
  const size = ICON_SIZE[variant]
  const glyph = (svgPath: string, btn: HTMLButtonElement) =>
    btn.replaceChildren(strokeIcon(svgPath, size, (STROKE_PX * 24) / size))
  const mk = (cls: string, title: string) => h('button', { class: `ytdc-wc-btn ${cls}`, type: 'button', title, 'aria-label': title, tabindex: -1 })
  const min = mk('ytdc-wc-min', t('minimize'))
  const max = mk('ytdc-wc-max', t('maximize'))
  const close = mk('ytdc-wc-close', t('close'))
  glyph(ICONS.winMinimize, min)
  glyph(ICONS.winMaximize, max)
  glyph(ICONS.winClose, close)

  min.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('window:minimize')
  })
  max.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('window:toggle-maximize')
  })
  close.addEventListener('click', (e) => {
    e.stopPropagation()
    jsb.send('window:close')
  })

  jsb.on('window:state', (s) => {
    const title = t(s.maximized ? 'restoreWindow' : 'maximize')
    max.title = title
    max.setAttribute('aria-label', title)
    glyph(s.maximized ? ICONS.winRestore : ICONS.winMaximize, max)
  })

  const root = h('div', { id: 'ytdc-window-controls', class: variant === 'fixed' ? 'ytdc-wc-fixed' : 'ytdc-wc-inline' }, min, max, close)
  // 双击三键区域不应触发最大化
  root.addEventListener('dblclick', (e) => e.stopPropagation())
  return root
}

import { h, icon } from './dom'
import { t } from './i18n'
import { ICONS } from './icons'
import { jsb } from './jsb'

/** Segoe Fluent Icons（Windows 11）/ Segoe MDL2 Assets（Windows 10）字形（docs 7.4） */
const GLYPH = { minimize: '\uE921', maximize: '\uE922', restore: '\uE923', close: '\uE8BB' }

function hasIconFont() {
  try {
    return document.fonts.check('10px "Segoe Fluent Icons"') || document.fonts.check('10px "Segoe MDL2 Assets"')
  } catch {
    return false
  }
}

/**
 * Windows 三键：主窗口挂在 body 下固定定位（variant 'fixed'），播放页放进 header 右侧（variant 'inline'）。
 * 最大化状态来自主进程推送的 window:state。
 */
export function buildWindowControls(variant: 'fixed' | 'inline') {
  // document.fonts.check 对本机不存在的字体也会返回 true，所以同时要求是 Windows
  const useFont = hasIconFont() && navigator.userAgent.includes('Windows')
  const glyph = (key: keyof typeof GLYPH, svgPath: string, btn: HTMLButtonElement) => {
    btn.replaceChildren(useFont ? document.createTextNode(GLYPH[key]) : icon(svgPath, 16))
  }
  const mk = (cls: string, title: string) => h('button', { class: `ytdc-wc-btn ${cls}`, type: 'button', title, 'aria-label': title, tabindex: -1 })
  const min = mk('ytdc-wc-min', t('minimize'))
  const max = mk('ytdc-wc-max', t('maximize'))
  const close = mk('ytdc-wc-close', t('close'))
  glyph('minimize', ICONS.winMinimize, min)
  glyph('maximize', ICONS.winMaximize, max)
  glyph('close', ICONS.winClose, close)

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
    if (s.maximized) glyph('restore', ICONS.winRestore, max)
    else glyph('maximize', ICONS.winMaximize, max)
  })

  const root = h('div', { id: 'ytdc-window-controls', class: variant === 'fixed' ? 'ytdc-wc-fixed' : 'ytdc-wc-inline' }, min, max, close)
  // 双击三键区域不应触发最大化
  root.addEventListener('dblclick', (e) => e.stopPropagation())
  return root
}

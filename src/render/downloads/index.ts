import { languageDef } from '../../shared/i18n'
import { mountShadow, type ShadowApp } from '../download/shadow'
import downloadCss from '../download/download.css?inline'
import { onReady, whenRoot } from '../shared/dom'
import { language, t } from '../shared/i18n'
import App from './App.vue'
import css from './downloads.css?inline'

/** 下载管理页（download 10.1）：主窗口里的本地页面 resources/downloads.html */
export function isDownloadsPage() {
  return location.protocol === 'file:' && location.pathname.endsWith('/downloads.html')
}

let app: ShadowApp | null = null

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])

/**
 * 焦点是否在管理页的文本输入位置（搜索框）。页面挂在 closed Shadow DOM 里，键盘事件冒泡到外面时 target
 * 被换成宿主元素，主页面的 B / G 单字母快捷键靠 isEditable(e.target) 判断不出来，要调用这里
 */
export function downloadsPageEditing(): boolean {
  const el = app?.root.activeElement as HTMLElement | null | undefined
  if (!el) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)
}

/**
 * 挂载管理页（download 10.3）。header、设置 modal 由主窗口 preload 的 startMainPage 挂上，这里只挂页面内容。
 * 页面内容用 Vue 写，挂在 closed Shadow DOM 里，颜色变量和设置 modal 共用（download.css）
 */
export function startDownloadsPage() {
  whenRoot(() => {
    document.documentElement.lang = languageDef(language()).hl
  })
  onReady(() => {
    // 窗口标题为"下载"（download 10.3）。preload 顶层执行时文档还没解析，<title> 会覆盖提前设置的值，放到 DOM 就绪后
    document.title = t('downloads')
    if (app) return
    const mount = document.getElementById('ytdc-downloads') ?? document.body
    app = mountShadow({
      id: 'ytdc-downloads-host',
      css: [downloadCss, css],
      component: App,
      hostStyle: 'display:block;',
      parent: () => mount,
    })
    // 管理页里的单字母按键不交给页面上的其它监听（冒泡阶段）；Esc 留给菜单、确认框
    app.host.addEventListener('keydown', (e) => {
      if (downloadsPageEditing()) e.stopPropagation()
    })
  })
}

import { classify, YOUTUBE_HOME } from '../../shared/urls'
import { htmlClass, onReady } from '../shared/dom'
import { HAS_WINDOW_CONTROLS, IS_MAC_UI } from '../shared/platform'
import { buildWindowControls } from '../shared/window-controls'
import { createSettingsModal } from './settings-modal/mount'

export function isOfflinePage() {
  return location.protocol === 'file:' && location.pathname.endsWith('/offline.html')
}

/**
 * 网络错误提示页（docs 17.4）：主进程在主窗口加载 YouTube 失败时打开 resources/offline.html，
 * 这里按代理模式填写提示，"打开网络设置"直接在本页打开设置 modal 的网络分组，"重试"重新加载失败的地址。
 */
export function initOfflinePage(controlsCss: string, insertCss: (css: string) => void) {
  const q = new URLSearchParams(location.search)
  const target = classify(q.get('url') ?? '')
  const retryUrl = target.kind === 'site' ? target.url : YOUTUBE_HOME
  const mode = q.get('mode') ?? 'system'

  htmlClass(IS_MAC_UI ? 'ytdc-mac' : 'ytdc-win', true)
  if (HAS_WINDOW_CONTROLS) insertCss(controlsCss)

  let settingsBtn: HTMLElement | null = null
  const modal = createSettingsModal({ onOpenChange: () => {}, returnFocus: () => settingsBtn })

  onReady(() => {
    // 页面颜色跟随系统；客户端 UI（三键、设置 modal）按 html[dark] 取色
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const syncDark = () => document.documentElement.toggleAttribute('dark', dark.matches)
    syncDark()
    dark.addEventListener('change', syncDark)

    const $ = (id: string) => document.getElementById(id)
    const desc = q.get('desc') || '网络错误'
    const code = q.get('code') ?? ''
    $('ytdc-reason')!.textContent = code === 'TIMEOUT' ? '连接 YouTube 超时。' : `网络连接失败（${desc}）。`
    $('ytdc-error')!.textContent = code ? `${desc} (${code})` : desc
    const hint = $(`ytdc-hint-${mode === 'custom' ? 'custom' : mode === 'direct' ? 'direct' : 'system'}`)
    hint?.removeAttribute('hidden')
    const proxyEl = $('ytdc-proxy-url')
    if (proxyEl) proxyEl.textContent = q.get('proxy') ?? ''

    settingsBtn = $('ytdc-open-network')
    settingsBtn?.addEventListener('click', () => modal.open('network'))
    $('ytdc-retry')?.addEventListener('click', () => {
      location.href = retryUrl
    })
    if (HAS_WINDOW_CONTROLS) document.body.append(buildWindowControls('fixed'))
  })
}

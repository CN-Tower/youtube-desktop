import { classify, YOUTUBE_HOME } from '../../shared/urls'
import { onReady, whenRoot } from '../shared/dom'
import type { SettingsTab } from './settings-modal/api'

export function isOfflinePage() {
  return location.protocol === 'file:' && location.pathname.endsWith('/offline.html')
}

/**
 * 本地页面 resources/offline.html（docs 17.4）。主窗口在 YouTube 页面提交之前显示它，header 和四个按钮由主窗口 preload 挂上：
 * - 启动页（state=loading）：只有 header。主进程接着加载 YouTube，YouTube 返回响应之前窗口里一直是这个页面；
 * - 网络错误提示页：按代理模式填写提示，"打开网络设置"打开设置 modal 的网络分组，"重试"重新加载失败的地址。
 */
export function initOfflinePage(openSettings: (tab: SettingsTab, from: HTMLElement) => void) {
  const q = new URLSearchParams(location.search)

  // 页面颜色跟随系统；客户端 UI（四个按钮、三键、设置 modal）按 html[dark] 取色，首帧之前设置好
  whenRoot(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const syncDark = () => document.documentElement.toggleAttribute('dark', dark.matches)
    syncDark()
    dark.addEventListener('change', syncDark)
  })

  if (q.get('state') === 'loading') return

  const target = classify(q.get('url') ?? '')
  const retryUrl = target.kind === 'site' ? target.url : YOUTUBE_HOME
  const mode = q.get('mode') ?? 'system'

  onReady(() => {
    const $ = (id: string) => document.getElementById(id)
    const desc = q.get('desc') || '网络错误'
    const code = q.get('code') ?? ''
    $('ytdc-reason')!.textContent = code === 'TIMEOUT' ? '连接 YouTube 超时。' : `网络连接失败（${desc}）。`
    $('ytdc-error')!.textContent = code ? `${desc} (${code})` : desc
    const hint = $(`ytdc-hint-${mode === 'custom' ? 'custom' : mode === 'direct' ? 'direct' : 'system'}`)
    hint?.removeAttribute('hidden')
    const proxyEl = $('ytdc-proxy-url')
    if (proxyEl) proxyEl.textContent = q.get('proxy') ?? ''

    const networkBtn = $('ytdc-open-network')
    networkBtn?.addEventListener('click', () => openSettings('network', networkBtn))
    $('ytdc-retry')?.addEventListener('click', () => {
      location.href = retryUrl
    })
    $('ytdc-card')?.removeAttribute('hidden')
  })
}

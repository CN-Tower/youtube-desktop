import { languageDef } from '../../shared/i18n'
import { classify, YOUTUBE_HOME } from '../../shared/urls'
import youtubeLogo from '../assets/img/youtube.png?inline'
import { h, onReady, whenRoot } from '../shared/dom'
import { language, t, tNodes } from '../shared/i18n'
import type { SettingsTab } from '../settings/api'
import { jsb } from '../shared/jsb'

export function isOfflinePage() {
  return location.protocol === 'file:' && location.pathname.endsWith('/offline.html')
}

/** 启动页：YouTube 页面提交之前，窗口中心显示 loading 图，避免白屏（docs 17.4） */
function showLoading() {
  const img = document.createElement('img')
  img.className = 'ytdc-loading-img'
  img.src = youtubeLogo
  img.alt = ''
  img.draggable = false
  const overlay = document.createElement('div')
  overlay.id = 'ytdc-loading'
  overlay.setAttribute('role', 'status')
  overlay.setAttribute('aria-label', t('loadingYouTube'))
  overlay.append(img)
  whenRoot(() => (document.body ?? document.documentElement).append(overlay))
}

/**
 * 本地页面 resources/offline.html（docs 17.4）。主窗口在 YouTube 页面提交之前显示它，header 和四个按钮由主窗口 preload 挂上：
 * - 启动页（state=loading）：只有 header 和窗口中心的 loading 图。主进程接着加载 YouTube，YouTube 返回响应之前窗口里一直是这个页面；
 * - 网络错误提示页：按代理模式填写提示，"打开网络设置"打开设置 modal 的网络分组，"重试"重新加载失败的地址。
 */
export function initOfflinePage(openSettings: (tab: SettingsTab, from: HTMLElement) => void) {
  const q = new URLSearchParams(location.search)
  // 页面语言按客户端语言设置，中文简繁体按 lang 选字形
  whenRoot(() => {
    document.documentElement.lang = languageDef(language()).hl
  })

  // 页面颜色使用记住的主题：startMainPage 在 whenRoot 里按 jsb.platform.theme 设置 html[dark]，
  // offline.html 的颜色变量也按 html[dark] 切换（11.3）

  if (q.get('state') === 'loading') {
    showLoading()
    return
  }

  const target = classify(q.get('url') ?? '')
  const retryUrl = target.kind === 'site' ? target.url : YOUTUBE_HOME
  const mode = q.get('mode') ?? 'system'

  onReady(() => {
    const $ = (id: string) => document.getElementById(id)
    const code = q.get('code') ?? ''
    // 主进程传来的 desc 是 Chromium 的错误名（ERR_*），超时由客户端自己判断，显示翻译后的文案
    const desc = code === 'TIMEOUT' ? t('offlineTimeoutDesc') : q.get('desc') || t('offlineNetworkError')
    const strong = (text: string) => h('strong', {}, text)
    const mono = (text: string) => h('code', {}, text)
    const path = () => strong(`${t('clientSettings')} → ${t('tabNetwork')}`)

    document.title = t('offlineTitle')
    $('ytdc-title')!.textContent = t('offlineTitle')
    $('ytdc-reason')!.textContent = code === 'TIMEOUT' ? t('offlineReasonTimeout') : t('offlineReasonFailed', { desc })
    $('ytdc-hint')!.append(
      ...(mode === 'custom'
        ? tNodes('offlineHintCustom', { proxy: mono(q.get('proxy') ?? ''), path: path() })
        : mode === 'direct'
          ? tNodes('offlineHintDirect', { mode: strong(t('noProxy')), path: path() })
          : tNodes('offlineHintSystem', {
              mode: strong(t('followSystem')),
              path: path(),
              custom: strong(t('custom')),
              example: mono('http://127.0.0.1:7890'),
            })),
    )
    $('ytdc-detail')!.append(...tNodes('offlineErrorDetail', { error: mono(code ? `${desc} (${code})` : desc) }))

    const networkBtn = $('ytdc-open-network')!
    networkBtn.textContent = t('offlineOpenNetwork')
    networkBtn.addEventListener('click', () => openSettings('network', networkBtn))
    const retryBtn = $('ytdc-retry')!
    retryBtn.textContent = t('offlineRetry')
    retryBtn.addEventListener('click', () => {
      location.href = retryUrl
    })
    // 有已下载的视频时显示"观看已下载的视频"，进入管理页离线观看（download 10.2）
    const watchBtn = $('ytdc-watch-downloads')!
    watchBtn.textContent = t('downloadWatchDownloaded')
    watchBtn.addEventListener('click', () => jsb.send('download:open-page', { entry: 'offline' }))
    void jsb
      .invoke('download:list')
      .then((list) => (watchBtn.hidden = !list.some((x) => x.state === 'done' && x.fileExists !== false)))
      .catch(() => {})
    $('ytdc-card')?.removeAttribute('hidden')
  })
}

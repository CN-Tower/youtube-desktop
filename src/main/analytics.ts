import { WebContentsView, type WebContents } from 'electron'
import { IS_DEV } from './env'
import { log } from './log'
import { analyticsSession } from './session'

/**
 * 使用统计（Google Analytics，docs/ga-analytics.md）。
 *
 * 统计代码（GTM 容器）只在一个隐藏的页面里运行，不进入 YouTube 页面：
 * - 页面不挂到任何窗口上，使用独立分区 persist:analytics，拿不到 YouTube 的登录 Cookie；
 * - 不加载 preload、不登记 IPC 角色，不能调用客户端接口；禁止导航、弹窗、下载和全部网页权限；
 * - 页面地址是虚构的 https://app.youtube-desktop.invalid/（`.invalid` 不会被解析），由分区的 https 处理器直接返回，
 *   其它请求原样转发。用真实的 https 来源，GA 的 _ga Cookie 才能保存，同一台机器每次启动是同一个用户。
 *
 * 只上报启动和功能使用（事件名和参数见 AnalyticsEvent），不上报视频、网址、标题、搜索词和账号信息。
 * 开发环境默认不上报，YTDC_ANALYTICS=1 时上报，并带上 debug_mode，事件会出现在 GA 的 DebugView。
 */

const GTM_ID = 'GTM-N7GTFXFJ'
const HOST = 'app.youtube-desktop.invalid'
const PAGE_URL = `https://${HOST}/`
/** 统计页面还没就绪（加载中、网络不通）时最多缓存的事件数 */
const MAX_QUEUE = 50
const MAX_RESTARTS = 3

// body 撑高：GA 的"滚动"自动事件在页面滚到 90% 时上报，空页面一加载就算滚到底了。
// 视图同时设成普通窗口大小（createView），没有挂到窗口上时视口默认是 0×0，撑高也没用
const PAGE_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>YouTube Desktop</title>
<style>body { margin: 0; min-height: 100000px; }</style>
<script async src="https://www.googletagmanager.com/gtm.js?id=${GTM_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
</head>
<body></body>
</html>`

export type AnalyticsEvent =
  | 'app_start'
  | 'open_player'
  | 'open_browser'
  | 'switch_window_mode'
  | 'sign_in_start'
  | 'sign_in'
  | 'sign_in_failed'
  | 'sign_in_rejected'
  | 'sign_out'
  // 视频下载（specs/2026-12-17-download-videos.md 第 14 节）：不上报视频 ID、标题、文件路径
  | 'download_start'
  | 'download_done'
  | 'download_failed'
  | 'component_install'
  | 'open_downloads_page'

export type AnalyticsParams = Record<string, string | number | boolean>

const ENABLED = !IS_DEV || process.env.YTDC_ANALYTICS === '1'

let view: WebContentsView | null = null
let started = false
/** GTM 已经加载：可以直接发送事件 */
let ready = false
let restarts = 0
const queue: [AnalyticsEvent, AnalyticsParams][] = []

/** 上报一个事件。参数只放客户端自己的取值（版本、窗口模式、入口等），不要放网址、标题和账号信息 */
export function track(name: AnalyticsEvent, params: AnalyticsParams = {}) {
  if (!ENABLED) return
  const p = IS_DEV ? { ...params, debug_mode: true } : params
  const wc = contents()
  if (ready && wc) {
    send(wc, name, p)
    return
  }
  queue.push([name, p])
  if (queue.length > MAX_QUEUE) queue.shift()
}

function contents(): WebContents | null {
  const wc = view?.webContents
  return wc && !wc.isDestroyed() ? wc : null
}

function send(wc: WebContents, name: AnalyticsEvent, params: AnalyticsParams) {
  // 事件名是常量，参数用 JSON 编码后再拼进脚本
  void wc.executeJavaScript(`gtag('event', ${JSON.stringify(name)}, ${JSON.stringify(params)})`).catch(() => {})
}

function flush() {
  const wc = contents()
  if (!wc) return
  for (const [name, params] of queue.splice(0)) send(wc, name, params)
}

function setupSession() {
  const ses = analyticsSession()
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (e) => e.preventDefault())
  ses.protocol.handle('https', (req) => {
    const u = new URL(req.url)
    if (u.hostname === HOST) {
      if (u.pathname !== '/') return new Response(null, { status: 404 })
      return new Response(PAGE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    }
    // 开发时在日志里看到发出去的事件（只记录事件名）。GA 会把多个事件合并成一次请求，事件放在请求体里，每行一个
    if (IS_DEV && u.pathname.endsWith('/collect')) void logHit(u, req.clone())
    return ses.fetch(req, { bypassCustomProtocolHandlers: true })
  })
}

async function logHit(u: URL, req: Request) {
  const body = await req.text().catch(() => '')
  const names = [u.searchParams.get('en'), ...body.split(/\r?\n/).map((line) => new URLSearchParams(line).get('en'))].filter(Boolean)
  log.info(`[analytics] hit ${names.join(', ') || '?'}`)
}

function createView() {
  const v = new WebContentsView({
    webPreferences: {
      session: analyticsSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // 页面不在窗口里，不节流计时器，GA 的批量发送才能按时进行
      backgroundThrottling: false,
    },
  })
  v.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
  const wc = v.webContents
  wc.setAudioMuted(true)
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('did-finish-load', () => {
    // load 事件会等 async 脚本：这时还没有 google_tag_manager 说明 GTM 没加载成功（多半是网络不通）
    void wc
      .executeJavaScript(`!!window.google_tag_manager`)
      .then((loaded: boolean) => {
        ready = loaded
        if (loaded) flush()
        else log.warn('[analytics] GTM not loaded')
      })
      .catch(() => (ready = false))
  })
  wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) ready = false
  })
  wc.on('render-process-gone', (_e, d) => {
    log.warn('[analytics] page gone:', d.reason)
    ready = false
    view = null
    if (restarts++ < MAX_RESTARTS) setTimeout(createView, 5000)
  })
  view = v
  void wc.loadURL(PAGE_URL).catch(() => {})
}

/** app ready、主窗口创建之后调用一次 */
export function initAnalytics() {
  if (!ENABLED || started) return
  started = true
  setupSession()
  createView()
  log.info(`[analytics] started${IS_DEV ? ' (dev, debug_mode)' : ''}`)
}

/** 代理设置变化后：GTM 之前没加载成功就重新加载，缓存的事件随后发出 */
export function retryAnalytics() {
  if (!started || ready) return
  const wc = contents()
  if (wc) wc.reload()
  else createView()
}

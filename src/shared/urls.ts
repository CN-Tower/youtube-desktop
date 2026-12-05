/**
 * YouTube URL 分类，主进程和 preload 共用（docs 7.8 URL 分类表）。
 * 只做纯字符串处理，不依赖 Node 或 DOM 之外的 API。
 */

export type UrlKind =
  | 'video' // 视频：交给播放页
  | 'site' // 站内其它页面：主窗口浏览
  | 'login' // Google 登录相关页面：允许在应用内打开
  | 'blank' // about:blank
  | 'external' // 站外 http(s) / mailto：系统浏览器打开
  | 'invalid' // 无法解析或不允许的协议

export interface ClassifiedUrl {
  kind: UrlKind
  /** 规范化后的地址：视频统一为 https://www.youtube.com/watch?v=… 或 /shorts/…、/live/… */
  url: string
}

export const YOUTUBE_ORIGIN = 'https://www.youtube.com'
export const YOUTUBE_HOME = 'https://www.youtube.com/'

const YT_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com'])
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
/** 登录流程会经过的域名。accounts.google.<国家域名> 也算。 */
const LOGIN_HOST_RE = /^(accounts\.google\.[a-z.]+|accounts\.youtube\.com|consent\.youtube\.com|consent\.google\.[a-z.]+)$/
const VIDEO_ID_RE = /^[\w-]{6,20}$/
/** 视频页需要保留的查询参数 */
const KEEP_PARAMS = ['list', 'index', 't', 'start', 'pp']
/**
 * 站内不属于 YouTube 应用的页面（没有 `ytd-app`，也就没有默认 header），按路径第一段，按站外地址处理，
 * 在内置浏览器打开（docs 17.8）。主要是左侧导航底部的链接：关于、新闻、版权、联系我们、创作者、广告、
 * 条款、隐私权、政策与安全、YouTube 的运作方式。2026-12-05 逐个请求确认过，`/new`、`/premium`、`/trust` 等是应用页面，不在其中。
 * - 有的由服务器重定向到站外（`/about/` → about.youtube，`/t/privacy` → policies.google.com）；
 * - `/ads/` 返回 200 的空白页，再用 meta refresh + `location.href` 跳到 business.google.com，`will-redirect` 拦不到。
 *   如果按站内页面放行，主窗口会先提交这个空白文档，之后的站外跳转虽然被拦下，主窗口却停在空白页上（关闭浏览器页后黑屏）。
 * 不在列表里的这类页面由主页面检测到没有 `ytd-app` 后上报（`main:non-app-page`）兜底。
 */
const NON_APP_SEGMENTS = new Set(['about', 'ads', 'creators', 'howyoutubeworks', 'intl', 'jobs', 'kids', 'myfamily', 't', 'trends', 'yt'])

/** Shorts 播放地址（/shorts/<id>）。Shorts 默认留在主窗口，不自动交给播放页（7.14）。 */
export function isShortsUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (!YT_HOSTS.has(u.hostname.toLowerCase())) return false
    const seg = u.pathname.split('/').filter(Boolean)
    return seg[0] === 'shorts' && !!seg[1] && VIDEO_ID_RE.test(seg[1])
  } catch {
    return false
  }
}

export function isYouTubeHost(host: string): boolean {
  return YT_HOSTS.has(host.toLowerCase())
}

/** 页面 URL 是否属于 YouTube（用于 IPC 调用方校验，6.3） */
export function isYouTubePageUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'www.youtube.com' || u.hostname === 'm.youtube.com')
  } catch {
    return false
  }
}

export function isLoginUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && LOGIN_HOST_RE.test(u.hostname)
  } catch {
    return false
  }
}

function buildWatch(id: string, src: URLSearchParams): string {
  const out = new URLSearchParams()
  out.set('v', id)
  for (const k of KEEP_PARAMS) {
    const v = src.get(k)
    if (v) out.set(k, v)
  }
  return `${YOUTUBE_ORIGIN}/watch?${out.toString()}`
}

export function classify(raw: string): ClassifiedUrl {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { kind: 'invalid', url: raw }
  }
  if (u.href === 'about:blank') return { kind: 'blank', url: u.href }
  if (u.protocol === 'mailto:') return { kind: 'external', url: u.href }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { kind: 'invalid', url: u.href }

  const host = u.hostname.toLowerCase()

  if (SHORT_HOSTS.has(host)) {
    const id = u.pathname.slice(1).split('/')[0] ?? ''
    if (VIDEO_ID_RE.test(id)) return { kind: 'video', url: buildWatch(id, u.searchParams) }
    return { kind: 'site', url: YOUTUBE_HOME }
  }

  if (LOGIN_HOST_RE.test(host)) return { kind: 'login', url: u.href }

  if (!YT_HOSTS.has(host)) return { kind: 'external', url: u.href }

  // 统一到 https://www.youtube.com
  const path = u.pathname
  const seg = path.split('/').filter(Boolean)

  // 保留原地址：由内置浏览器加载，跟随它的重定向 / 跳转按语言打开对应的页面
  if (seg[0] && NON_APP_SEGMENTS.has(seg[0].toLowerCase())) return { kind: 'external', url: u.href }

  if (path === '/watch') {
    const id = u.searchParams.get('v')
    if (id && VIDEO_ID_RE.test(id)) return { kind: 'video', url: buildWatch(id, u.searchParams) }
    // 只有播放列表、没有 v 的播放页（如播放列表的"全部播放"）：YouTube 会从第一个视频开始播放
    const list = u.searchParams.get('list')
    if (list && /^[\w-]{2,64}$/.test(list)) return { kind: 'video', url: `${YOUTUBE_ORIGIN}/watch?list=${encodeURIComponent(list)}` }
  }
  if ((seg[0] === 'shorts' || seg[0] === 'live') && seg[1] && VIDEO_ID_RE.test(seg[1])) {
    return { kind: 'video', url: `${YOUTUBE_ORIGIN}/${seg[0]}/${seg[1]}${u.search}` }
  }
  if (seg[0] === 'embed' && seg[1] && VIDEO_ID_RE.test(seg[1])) {
    return { kind: 'video', url: buildWatch(seg[1], u.searchParams) }
  }
  return { kind: 'site', url: `${YOUTUBE_ORIGIN}${path}${u.search}${u.hash}` }
}

/**
 * YouTube 的站内跳转端点 `/redirect?q=…` 里的站外目标。
 * 主窗口 / 播放页的页面内链接（如左侧导航底部的条款、隐私政策）会先跳到这里再 302 到目标站，
 * 这些目标应交给内置浏览器，而不是让 YouTube 页面跟随重定向离开（docs 17.8）。
 */
export function externalRedirectTarget(raw: string): string | null {
  try {
    const u = new URL(raw)
    if (!YT_HOSTS.has(u.hostname.toLowerCase()) || u.pathname !== '/redirect') return null
    const q = u.searchParams.get('q')
    if (!q) return null
    const target = new URL(q)
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return null
    // 指向 YouTube 自己的中转交给 YouTube 处理
    if (YT_HOSTS.has(target.hostname.toLowerCase())) return null
    return target.toString()
  } catch {
    return null
  }
}

/** 给视频地址设置起播时间（窗口模式切换时恢复进度，9.1 第 6 步） */
export function withStartTime(url: string, seconds: number): string {
  try {
    const u = new URL(url)
    u.searchParams.delete('t')
    u.searchParams.delete('start')
    if (seconds > 0) u.searchParams.set('t', `${Math.floor(seconds)}s`)
    return u.toString()
  } catch {
    return url
  }
}

/**
 * 账号：登录状态、浏览器登录 / 手动导入 Cookie 的进度（docs 17.9）。
 * 主进程、设置 modal 共用；只做纯字符串处理。
 */
import { languageDef, type Language, type MessageKey } from './i18n'

export type AccountTaskState = 'idle' | 'waiting' | 'syncing' | 'success' | 'error' | 'cancelled'

/** 进度来自哪种登录方式：设置里显示在对应的行下面 */
export type AccountTaskSource = 'browser' | 'cookie'

export interface AccountTask {
  state: AccountTaskState
  source?: AccountTaskSource
  /** 词表 key，由显示的地方按当前语言翻译 */
  message?: MessageKey
  /** 文案里 {占位符} 的值 */
  params?: Record<string, string>
}

export interface AccountState {
  /** 主分区里有 YouTube 的登录 Cookie */
  signedIn: boolean
  /** 本机找到的 Chromium 内核浏览器（浏览器登录用），没有时为 null */
  browser: string | null
  task: AccountTask
}

/** youtube.com 上有其中任意一个，就认为已登录 */
export const SESSION_COOKIES: ReadonlySet<string> = new Set(['SID', '__Secure-1PSID', '__Secure-3PSID'])

export function hasSessionCookie(cookies: readonly { name: string }[]): boolean {
  return cookies.some((c) => SESSION_COOKIES.has(c.name))
}

/** 是否为 youtube.com / google.com 及其子域名（登录 Cookie 所在的域名） */
export function isAccountDomain(domain: string): boolean {
  const d = domain.replace(/^\./, '').toLowerCase()
  return d === 'youtube.com' || d.endsWith('.youtube.com') || d === 'google.com' || d.endsWith('.google.com')
}

export function isYouTubeCookieDomain(domain: string): boolean {
  const d = domain.replace(/^\./, '').toLowerCase()
  return d === 'youtube.com' || d.endsWith('.youtube.com')
}

/**
 * YouTube 的登录地址。passive=false：总是显示登录表单。
 * passive=true 时 Google 只静默检查已有登录，没有登录可能直接跳回 YouTube，登录窗口会当作登录结束关掉。
 */
export function signinUrl(language: Language): string {
  const hl = languageDef(language).hl
  const next = new URL('https://www.youtube.com/signin')
  next.searchParams.set('action_handle_signin', 'true')
  next.searchParams.set('app', 'desktop')
  next.searchParams.set('hl', hl)
  next.searchParams.set('next', 'https://www.youtube.com/')
  const u = new URL('https://accounts.google.com/ServiceLogin')
  u.searchParams.set('service', 'youtube')
  u.searchParams.set('uilel', '3')
  u.searchParams.set('passive', 'false')
  u.searchParams.set('continue', next.toString())
  u.searchParams.set('hl', hl)
  return u.toString()
}

export interface CookiePair {
  name: string
  value: string
}

/** 粘贴内容的长度上限，Cookie 请求头一般只有几 KB */
export const MAX_COOKIE_HEADER = 64 * 1024

const COOKIE_NAME_RE = /^[\w.-]+$/

/**
 * 解析从开发者工具复制的 Cookie 请求头：可以只是值（`a=1; b=2`），也可以带 `Cookie:` 前缀，
 * 或者是整段请求头（取 `cookie:` 那一行）。同名的只保留第一个（浏览器把路径更具体的放在前面）。
 */
export function parseCookieHeader(raw: string): CookiePair[] {
  const text = raw.replace(/\r/g, '').trim()
  if (!text) return []
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const line = lines.find((l) => /^cookie\s*:/i.test(l)) ?? lines.join(' ')
  const header = line.replace(/^cookie\s*:\s*/i, '')
  const seen = new Set<string>()
  const out: CookiePair[] = []
  for (const chunk of header.split(';')) {
    const i = chunk.indexOf('=')
    if (i <= 0) continue
    const name = chunk.slice(0, i).trim()
    let value = chunk.slice(i + 1).trim()
    if (!COOKIE_NAME_RE.test(name) || seen.has(name)) continue
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (!value) continue
    seen.add(name)
    out.push({ name, value })
  }
  return out
}

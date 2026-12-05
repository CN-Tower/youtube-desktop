import { app, session, type CookiesSetDetails } from 'electron'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  hasSessionCookie,
  isAccountDomain,
  isYouTubeCookieDomain,
  MAX_COOKIE_HEADER,
  parseCookieHeader,
  SESSION_COOKIES,
  signinUrl,
  type AccountState,
  type AccountTask,
  type CookiePair,
} from '../../shared/account'
import type { Language } from '../../shared/i18n'
import type { ProxySettings } from '../../shared/settings'
import { YOUTUBE_HOME } from '../../shared/urls'
import { track } from '../analytics'
import { log } from '../log'
import { proxyConfig, youtubeSession } from '../session'
import { BrowserLogin, type BrowserCookie } from './browser-login'
import { findLoginBrowser } from './browsers'

export interface AccountHooks {
  push(state: AccountState): void
  proxy(): ProxySettings
  language(): Language
  /** 主分区的登录 Cookie 换了：同步播放页分区，刷新主窗口和播放页 */
  sessionChanged(): Promise<void>
  /** 浏览器登录结束后把主窗口切回前台 */
  showMain(): void
}

/** 验证 Cookie 用的内存分区（不落盘），每次用完清空 */
const CHECK_PARTITION = 'ytdc-account-check'
/** PREF 存着客户端的主题、语言，登录 / 退出都保留客户端自己的 */
const KEEP = new Set(['PREF'])
/** 浏览器里是 HttpOnly 的登录 Cookie。SAPISID、APISID 等必须能被页面脚本读到（YouTube 用它计算请求签名） */
const HTTP_ONLY = new Set([
  'SID',
  'HSID',
  'SSID',
  'LOGIN_INFO',
  '__Secure-1PSID',
  '__Secure-3PSID',
  '__Secure-1PSIDTS',
  '__Secure-3PSIDTS',
  '__Secure-1PSIDCC',
  '__Secure-3PSIDCC',
])
/** 手动导入的 Cookie 没有过期时间，按一年写入；之后 YouTube 会按自己的规则续期 */
const MANUAL_COOKIE_TTL = 365 * 24 * 60 * 60

function cookieUrl(domain: string, path: string) {
  return `https://${domain.replace(/^\./, '')}${path.startsWith('/') ? path : `/${path}`}`
}

function sameSite(v: BrowserCookie['sameSite']): CookiesSetDetails['sameSite'] {
  if (v === 'None') return 'no_restriction'
  if (v === 'Lax') return 'lax'
  if (v === 'Strict') return 'strict'
  return 'unspecified'
}

/** 浏览器里读到的 Cookie：只取 youtube.com / google.com 的；域名不以点开头的是 host-only，写入时不能带 domain */
function fromBrowser(cookies: BrowserCookie[]): CookiesSetDetails[] {
  const now = Date.now() / 1000
  const out: CookiesSetDetails[] = []
  for (const c of cookies) {
    if (!isAccountDomain(c.domain) || KEEP.has(c.name) || c.partitionKey) continue
    const persistent = !c.session && c.expires > 0
    if (persistent && c.expires < now) continue
    out.push({
      url: cookieUrl(c.domain, c.path || '/'),
      name: c.name,
      value: c.value,
      ...(c.domain.startsWith('.') ? { domain: c.domain } : {}),
      path: c.path || '/',
      secure: c.secure,
      httpOnly: c.httpOnly,
      sameSite: sameSite(c.sameSite),
      ...(persistent ? { expirationDate: c.expires } : {}),
    })
  }
  return out
}

/** 粘贴的 Cookie 请求头只有名字和值：写到 .youtube.com；__Host- 前缀的只能是 www.youtube.com 的 host-only Cookie */
function fromHeader(pairs: CookiePair[]): CookiesSetDetails[] {
  const expirationDate = Math.floor(Date.now() / 1000) + MANUAL_COOKIE_TTL
  return pairs
    .filter((p) => !KEEP.has(p.name))
    .map((p) => ({
      url: YOUTUBE_HOME,
      name: p.name,
      value: p.value,
      ...(p.name.startsWith('__Host-') ? {} : { domain: '.youtube.com' }),
      path: '/',
      secure: true,
      httpOnly: HTTP_ONLY.has(p.name),
      sameSite: p.name.startsWith('__Secure-3P') ? 'no_restriction' : 'unspecified',
      expirationDate,
    }))
}

/**
 * 账号（docs 17.9）。默认的登录方式仍是独立登录窗口（login-window.ts）；
 * Google 拒绝内嵌浏览器登录时，用下面两种方式兜底：
 * - 浏览器登录：用本机 Chromium 内核浏览器登录，读取 Cookie 写回主分区；
 * - 手动导入：粘贴任意浏览器里 youtube.com 请求的 Cookie 请求头。
 * 两种方式写入前都先在内存分区里验证一次，确认 YouTube 认这些 Cookie，避免覆盖掉现有的登录。
 */
export class AccountService {
  private task: AccountTask = { state: 'idle' }
  private readonly login = new BrowserLogin()
  /** 进行中的浏览器登录（含结束后的写入），退出登录前要等它结束 */
  private pending: Promise<void> | null = null
  private lastPushed = ''
  private updateTimer: NodeJS.Timeout | null = null

  constructor(private readonly hooks: AccountHooks) {
    // 登录窗口、YouTube 自己的退出登录也会改变登录状态：监听主分区的登录 Cookie
    youtubeSession().cookies.on('changed', (_e, cookie) => {
      if (SESSION_COOKIES.has(cookie.name) && isYouTubeCookieDomain(cookie.domain ?? '')) this.scheduleUpdate()
    })
  }

  private get profileDir() {
    return join(app.getPath('userData'), 'login-browser')
  }

  async state(): Promise<AccountState> {
    let signedIn = false
    try {
      signedIn = hasSessionCookie(await youtubeSession().cookies.get({ domain: 'youtube.com' }))
    } catch (e) {
      log.warn('[account] read cookies failed:', (e as Error).message)
    }
    return { signedIn, browser: findLoginBrowser()?.name ?? null, task: this.task }
  }

  private scheduleUpdate() {
    if (this.updateTimer) clearTimeout(this.updateTimer)
    this.updateTimer = setTimeout(() => {
      this.updateTimer = null
      void this.update()
    }, 300)
  }

  private async update() {
    const s = await this.state()
    const key = JSON.stringify(s)
    if (key === this.lastPushed) return
    this.lastPushed = key
    this.hooks.push(s)
  }

  private setTask(task: AccountTask) {
    this.task = task
    void this.update()
  }

  /** 设置 modal 关闭：结束了的进度提示不再保留 */
  clearFinishedTask() {
    if (this.task.state === 'success' || this.task.state === 'error' || this.task.state === 'cancelled') this.setTask({ state: 'idle' })
  }

  /** 默认登录方式（独立登录窗口）的入口地址 */
  signinUrl() {
    return signinUrl(this.hooks.language())
  }

  get browserLoginRunning() {
    return this.login.running
  }

  /** 浏览器登录：立即返回，进度通过 account:state 推送 */
  startBrowserLogin() {
    if (this.login.running) return
    const browser = findLoginBrowser()
    if (!browser) {
      this.setTask({ state: 'error', source: 'browser', message: 'browserSigninNoBrowser' })
      return
    }
    this.setTask({ state: 'waiting', source: 'browser', message: 'accountBrowserWaiting', params: { browser: browser.name } })
    track('sign_in_start', { method: 'browser' })
    const pending = this.login
      .run(browser, { url: this.signinUrl(), profileDir: this.profileDir, proxy: this.hooks.proxy() })
      .then(async (r) => {
        if (r.kind === 'cookies') {
          this.hooks.showMain()
          await this.apply(fromBrowser(r.cookies), 'browser')
        } else if (r.kind === 'timeout') this.setTask({ state: 'error', source: 'browser', message: 'accountTimeout' })
        else if (r.kind === 'cancelled') this.setTask({ state: 'cancelled', source: 'browser', message: 'accountCancelled' })
        else this.setTask({ state: 'cancelled', source: 'browser', message: 'accountBrowserClosed' })
      })
      .catch((e: Error) => {
        log.warn('[account] browser login failed:', e.message)
        this.setTask({ state: 'error', source: 'browser', message: 'accountBrowserFailed', params: { browser: browser.name, error: e.message } })
      })
      .finally(() => {
        if (this.pending === pending) this.pending = null
      })
    this.pending = pending
  }

  cancelBrowserLogin() {
    this.login.cancel()
  }

  async importCookies(raw: unknown): Promise<AccountTask> {
    const fail = (message: AccountTask['message']): AccountTask => {
      this.setTask({ state: 'error', source: 'cookie', message })
      return this.task
    }
    if (this.login.running) return fail('accountBrowserRunning')
    if (typeof raw !== 'string' || raw.length > MAX_COOKIE_HEADER) return fail('accountCookieInvalid')
    const pairs = parseCookieHeader(raw)
    if (!pairs.length) return fail('accountCookieEmpty')
    if (!hasSessionCookie(pairs)) return fail('accountCookieMissing')
    await this.apply(fromHeader(pairs), 'cookie')
    return this.task
  }

  /** 验证通过（或无法验证）后替换主分区里 youtube.com / google.com 的 Cookie */
  private async apply(cookies: CookiesSetDetails[], source: 'browser' | 'cookie') {
    this.setTask({ state: 'syncing', source, message: 'accountSyncing' })
    const verified = await this.verify(cookies)
    if (verified === false) {
      log.warn(`[account] ${source} sign-in rejected by YouTube (LOGGED_IN=false)`)
      this.setTask({ state: 'error', source, message: 'accountVerifyFailed' })
      track('sign_in_failed', { method: source, reason: 'verify' })
      return
    }
    try {
      await this.clearAccountCookies()
      const ses = youtubeSession()
      let ok = 0
      for (const c of cookies) {
        try {
          await ses.cookies.set(c)
          ok++
        } catch {
          // 个别 Cookie 可能被 Chromium 拒绝（例如属性不合法），登录相关的一般都能写入
        }
      }
      await ses.cookies.flushStore().catch(() => {})
      log.info(`[account] ${source} sign-in: wrote ${ok}/${cookies.length} cookies (verified=${verified})`)
      if (!ok) throw new Error('no cookie written')
    } catch (e) {
      this.setTask({ state: 'error', source, message: 'accountWriteFailed', params: { error: (e as Error).message } })
      track('sign_in_failed', { method: source, reason: 'write' })
      return
    }
    this.setTask({ state: 'success', source, message: 'accountSignedIn' })
    track('sign_in', { method: source })
    await this.hooks.sessionChanged()
  }

  /** 在内存分区里带上这些 Cookie 请求一次 YouTube 首页，看 ytcfg 的 LOGGED_IN；网络不通等情况返回 null */
  private async verify(cookies: CookiesSetDetails[]): Promise<boolean | null> {
    const ses = session.fromPartition(CHECK_PARTITION)
    try {
      await ses.clearStorageData({ storages: ['cookies'] })
      await ses.setProxy(proxyConfig(this.hooks.proxy()))
      for (const c of cookies) await ses.cookies.set(c).catch(() => {})
      const res = await ses.fetch(YOUTUBE_HOME, { credentials: 'include', signal: AbortSignal.timeout(15_000) })
      const html = await res.text()
      if (html.includes('"LOGGED_IN":true')) return true
      if (html.includes('"LOGGED_IN":false')) return false
      return null
    } catch (e) {
      log.warn('[account] verify failed:', (e as Error).message)
      return null
    } finally {
      await ses.clearStorageData({ storages: ['cookies'] }).catch(() => {})
    }
  }

  private async clearAccountCookies() {
    const ses = youtubeSession()
    for (const c of await ses.cookies.get({})) {
      if (!c.domain || !isAccountDomain(c.domain) || KEEP.has(c.name)) continue
      await ses.cookies.remove(cookieUrl(c.domain, c.path || '/'), c.name).catch(() => {})
    }
  }

  /**
   * 退出登录：删掉主分区里 youtube.com / google.com 的 Cookie（保留 PREF），
   * 以及浏览器登录用的 profile（里面还有 Google 的登录状态，下次浏览器登录会直接用上）。
   * 只清本机数据，不会让这个 Google 会话在服务器端失效。
   */
  async signOut() {
    this.login.cancel()
    await this.pending
    await this.clearAccountCookies()
    await youtubeSession().cookies.flushStore().catch(() => {})
    await rm(this.profileDir, { recursive: true, force: true }).catch((e: Error) => log.warn('[account] remove profile failed:', e.message))
    log.info('[account] signed out')
    track('sign_out')
    this.setTask({ state: 'idle' })
    await this.hooks.sessionChanged()
  }

  dispose() {
    this.login.dispose()
  }
}

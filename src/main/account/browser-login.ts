import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isYouTubeCookieDomain, SESSION_COOKIES } from '../../shared/account'
import type { ProxySettings } from '../../shared/settings'
import { log } from '../log'
import type { LoginBrowser } from './browsers'

/** DevTools 协议 Storage.getCookies 返回的 Cookie */
export interface BrowserCookie {
  name: string
  value: string
  domain: string
  path: string
  /** 秒；会话 Cookie 为 -1 */
  expires: number
  httpOnly: boolean
  secure: boolean
  session: boolean
  sameSite?: 'Strict' | 'Lax' | 'None'
  partitionKey?: unknown
}

export type BrowserLoginResult =
  | { kind: 'cookies'; cookies: BrowserCookie[] }
  | { kind: 'closed' | 'cancelled' | 'timeout' }

export class BrowserLoginError extends Error {}

const LOGIN_TIMEOUT_MS = 10 * 60 * 1000
const DEVTOOLS_TIMEOUT_MS = 20_000
const POLL_MS = 1500
/** 读到登录 Cookie 后再等一会，让 YouTube 把其它 Cookie 写完 */
const SETTLE_MS = 2000

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
  })

/** 最小的 DevTools 协议客户端：只用到浏览器级的命令，不附加到页面 */
class Cdp {
  private nextId = 1
  private readonly pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }>()
  closed = false

  private constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      let msg: { id?: number; result?: unknown; error?: { message?: string } }
      try {
        msg = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data as ArrayBuffer).toString())
      } catch {
        return
      }
      const entry = typeof msg.id === 'number' ? this.pending.get(msg.id) : undefined
      if (!entry) return
      this.pending.delete(msg.id!)
      clearTimeout(entry.timer)
      if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'))
      else entry.resolve(msg.result)
    })
    ws.addEventListener('close', () => {
      this.closed = true
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer)
        entry.reject(new Error('DevTools connection closed'))
        this.pending.delete(id)
      }
    })
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      const timer = setTimeout(() => {
        ws.close()
        reject(new Error('DevTools connection timeout'))
      }, 10_000)
      ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve(new Cdp(ws))
      }, { once: true })
      ws.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('DevTools connection failed'))
      }, { once: true })
    })
  }

  send<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) return Promise.reject(new Error('DevTools connection closed'))
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method} timeout`))
      }, 10_000)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  close() {
    this.closed = true
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}

/** 客户端的代理设置换成浏览器的启动参数；跟随系统时浏览器本来就用系统代理 */
function proxyArgs(proxy: ProxySettings): string[] {
  if (proxy.mode === 'direct') return ['--no-proxy-server']
  if (proxy.mode === 'custom' && proxy.url) return [`--proxy-server=${proxy.url}`]
  return []
}

function hasYouTubeSession(cookies: BrowserCookie[]) {
  return cookies.some((c) => SESSION_COOKIES.has(c.name) && isYouTubeCookieDomain(c.domain))
}

/** 浏览器用 --remote-debugging-port=0 启动后，把实际端口和浏览器 WebSocket 路径写进 profile 下的这个文件 */
async function readDevToolsEndpoint(profileDir: string): Promise<string | null> {
  try {
    const [port, path] = (await readFile(join(profileDir, 'DevToolsActivePort'), 'utf8')).split('\n').map((s) => s.trim())
    if (!/^\d+$/.test(port ?? '') || !path?.startsWith('/devtools/browser/')) return null
    return `ws://127.0.0.1:${port}${path}`
  } catch {
    return null
  }
}

/**
 * 浏览器登录（docs 17.9）：Google 拒绝在内嵌浏览器里登录，这里用本机的 Chromium 内核浏览器打开登录页，
 * 使用客户端专用的 profile（不碰用户自己的浏览器数据）。用户在浏览器里登录，密码不经过客户端；
 * 客户端通过本机 DevTools 端口轮询 Cookie，出现 YouTube 登录 Cookie 后读取全部 Cookie 并关闭浏览器。
 */
export class BrowserLogin {
  private child: ChildProcess | null = null
  private cdp: Cdp | null = null
  private abort: AbortController | null = null

  get running() {
    return this.abort !== null
  }

  cancel() {
    this.abort?.abort()
  }

  async run(browser: LoginBrowser, opts: { url: string; profileDir: string; proxy: ProxySettings }): Promise<BrowserLoginResult> {
    if (this.abort) throw new BrowserLoginError('already running')
    const abort = new AbortController()
    this.abort = abort
    const signal = abort.signal
    try {
      await mkdir(opts.profileDir, { recursive: true })
      // 上次异常退出留下的端口文件：删掉再启动，避免连到不存在的端口
      await rm(join(opts.profileDir, 'DevToolsActivePort'), { force: true })

      let spawnError: Error | null = null
      const child = spawn(
        browser.path,
        [
          `--user-data-dir=${opts.profileDir}`,
          '--remote-debugging-port=0',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-sync',
          '--disable-extensions',
          '--disable-default-apps',
          '--new-window',
          '--window-size=1100,860',
          ...proxyArgs(opts.proxy),
          opts.url,
        ],
        { stdio: 'ignore' },
      )
      this.child = child
      child.once('error', (e) => (spawnError = e))
      let exited = false
      child.once('exit', () => (exited = true))
      log.info(`[account] browser login started (${browser.name})`)

      // 等浏览器写出 DevTools 端口
      let endpoint: string | null = null
      const deadline = Date.now() + DEVTOOLS_TIMEOUT_MS
      while (!endpoint && !signal.aborted && !spawnError && !exited && Date.now() < deadline) {
        await sleep(250, signal)
        endpoint = await readDevToolsEndpoint(opts.profileDir)
      }
      if (signal.aborted) return { kind: 'cancelled' }
      if (spawnError) throw new BrowserLoginError((spawnError as Error).message)
      // 进程马上退出：多半是同一个 profile 已经有浏览器在运行（上次没关掉的登录窗口）
      if (!endpoint && exited) throw new BrowserLoginError('browser exited, close the previous sign-in window and retry')
      if (!endpoint) throw new BrowserLoginError('DevTools port not ready')

      const cdp = await Cdp.connect(endpoint)
      this.cdp = cdp

      const started = Date.now()
      let noPage = 0
      while (!signal.aborted && !cdp.closed) {
        if (Date.now() - started > LOGIN_TIMEOUT_MS) return { kind: 'timeout' }
        const cookies = await cdp.send<{ cookies: BrowserCookie[] }>('Storage.getCookies').then((r) => r.cookies, () => null)
        if (cookies && hasYouTubeSession(cookies)) {
          await sleep(SETTLE_MS, signal)
          if (signal.aborted) break
          const latest = await cdp.send<{ cookies: BrowserCookie[] }>('Storage.getCookies').then((r) => r.cookies, () => cookies)
          log.info('[account] browser login finished')
          return { kind: 'cookies', cookies: latest }
        }
        // macOS 关掉最后一个窗口后浏览器进程还在：连续两次没有页面就当作用户关闭了登录窗口
        const pages = await cdp
          .send<{ targetInfos: { type: string }[] }>('Target.getTargets')
          .then((r) => r.targetInfos.filter((t) => t.type === 'page').length, () => 1)
        noPage = pages === 0 ? noPage + 1 : 0
        if (noPage >= 2) break
        await sleep(POLL_MS, signal)
      }
      return { kind: signal.aborted ? 'cancelled' : 'closed' }
    } finally {
      await this.closeBrowser()
      if (this.abort === abort) this.abort = null
    }
  }

  /** 先让浏览器正常退出（profile 正常落盘），3s 后还在就结束进程；等进程退出后再返回 */
  private async closeBrowser() {
    const cdp = this.cdp
    this.cdp = null
    if (cdp && !cdp.closed) {
      await cdp.send('Browser.close').catch(() => {})
      cdp.close()
    }
    const child = this.child
    this.child = null
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill()
        resolve()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  /** 退出客户端：直接结束浏览器进程 */
  dispose() {
    this.abort?.abort()
    this.cdp?.close()
    this.cdp = null
    if (this.child && this.child.exitCode === null) this.child.kill()
    this.child = null
  }
}

import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { WebContents } from 'electron'
import { fileExt, MEDIA_TYPES, parseRange } from '../../shared/download'
import { log } from '../log'
import { playerSession } from '../session'

/**
 * ytdc-media 协议（specs/2026-12-17-download-videos.md 11.2）：本地播放页的 <video> 通过它读取已下载的文件，页面拿不到文件路径。
 *
 * - 协议在 app ready 之前登记为特权协议（MEDIA_SCHEME_PRIVILEGES，由 src/main/index.ts 统一调用
 *   protocol.registerSchemesAsPrivileged，整个应用只能调用一次）；
 * - 处理函数只注册在播放页分区，主分区（主页面、内置浏览器、登录窗口）请求 ytdc-media:// 直接失败；
 * - 播放页分区里也运行着 YouTube 页面，实测同一分区的 https 页面能把 ytdc-media:// 当作 <video> 加载，处理函数收到的
 *   请求没有 Referer 和 Origin（11.6），所以访问权限只靠令牌：16 字节随机数，base64url，绑定一个 webContents，
 *   每个 webContents 同时只有一个有效令牌，主框架开始新的跨文档导航或被销毁时作废；
 * - 自己按 Range 返回 206：直接 net.fetch('file://…') 转发不支持 Range，不能拖动进度条（11.6）。
 *
 * 日志前缀 [media]，只记录记录 ID 和状态码，不记录路径和令牌。
 */

export const MEDIA_SCHEME = 'ytdc-media'
export const MEDIA_SCHEME_PRIVILEGES: Electron.CustomScheme = {
  scheme: MEDIA_SCHEME,
  // stream：媒体流式读取需要
  privileges: { standard: true, secure: true, stream: true },
}

interface Grant {
  recordId: string
  filePath: string
  wcId: number
}

const grants = new Map<string, Grant>()
/** webContents ID → 它当前的令牌 */
const byContents = new Map<number, string>()
const watched = new Set<number>()

function revoke(wcId: number) {
  const token = byContents.get(wcId)
  if (token) grants.delete(token)
  byContents.delete(wcId)
}

/** 本地播放页调用 local:open 时生成令牌；返回 ytdc-media://play/<令牌> */
export function grantMedia(wc: WebContents, recordId: string, filePath: string): string {
  revoke(wc.id)
  const token = randomBytes(16).toString('base64url')
  grants.set(token, { recordId, filePath, wcId: wc.id })
  byContents.set(wc.id, token)
  if (!watched.has(wc.id)) {
    watched.add(wc.id)
    const id = wc.id
    // 后退回到本地播放页时页面重新调用 local:open 拿新令牌
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) revoke(id)
    })
    wc.once('destroyed', () => {
      revoke(id)
      watched.delete(id)
    })
  }
  return `${MEDIA_SCHEME}://play/${token}`
}

/** 这个 webContents 当前令牌绑定的记录（local:position 校验 id 用） */
export function grantedRecord(wcId: number): string | undefined {
  const token = byContents.get(wcId)
  return token ? grants.get(token)?.recordId : undefined
}

/** 删除文件前作废指向它的令牌 */
export function revokeRecord(recordId: string) {
  for (const [token, g] of grants) {
    if (g.recordId !== recordId) continue
    grants.delete(token)
    byContents.delete(g.wcId)
  }
}

function respond(status: number, headers: Record<string, string> = {}) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

async function handle(req: Request): Promise<Response> {
  let token = ''
  try {
    const u = new URL(req.url)
    if (u.hostname !== 'play') return respond(404)
    token = u.pathname.replace(/^\/+/, '')
  } catch {
    return respond(404)
  }
  const g = grants.get(token)
  if (!g) {
    log.warn('[media] unknown token → 404')
    return respond(404)
  }
  const ext = fileExt(g.filePath)
  const type = MEDIA_TYPES[ext]
  let size: number
  try {
    const st = await stat(g.filePath)
    if (!st.isFile() || !type) throw new Error('not a media file')
    size = st.size
  } catch {
    log.warn(`[media] ${g.recordId} → 404`)
    return respond(404)
  }
  const range = parseRange(req.headers.get('range'), size)
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' }
  if (range.status === 416) {
    log.warn(`[media] ${g.recordId} → 416`)
    return respond(416, { 'Content-Range': `bytes */${size}` })
  }
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { ...base, 'Content-Length': String(size) } })
  if (range.status === 206) {
    const { start, end } = range
    const body = Readable.toWeb(createReadStream(g.filePath, { start, end })) as ReadableStream
    return new Response(body, {
      status: 206,
      headers: { ...base, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
    })
  }
  const body = Readable.toWeb(createReadStream(g.filePath)) as ReadableStream
  return new Response(body, { status: 200, headers: { ...base, 'Content-Length': String(size) } })
}

/** app ready 之后调用：只在播放页分区注册处理函数 */
export function registerMediaProtocol() {
  const ses = playerSession()
  if (ses.protocol.isProtocolHandled(MEDIA_SCHEME)) return
  ses.protocol.handle(MEDIA_SCHEME, (req) =>
    handle(req).catch((e: Error) => {
      log.warn('[media] handler failed:', e.message)
      return respond(500)
    }),
  )
  // 主分区不注册（download 11.2）：那里的页面请求 ytdc-media:// 直接失败
}

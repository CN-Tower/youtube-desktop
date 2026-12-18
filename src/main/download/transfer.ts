import { createHash, type Hash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rm, stat, type FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * 下载组件文件的传输层：可续传、自动重试、空闲超时（docs/components.md 第 2 节）。
 *
 * 2026-12-18：Windows 的 FFmpeg 整包约 206 MB，之前用一次 fetch + 30 分钟总超时，传到 99% 断掉就丢掉整个文件，
 * 下次从 0 重新下载；而且连接正常结束但字节数不够时只会报 SHA-256 对不上。这里改成：
 * - 临时文件按期望的 SHA-256 命名（<userData>/components/.tmp/<sha256>.part），失败、退出都保留；
 *   重试（包括重启客户端后）带 Range 从已有字节续传；服务器不支持 Range（200）时从头来，不会拼坏文件；
 * - 整个下载没有总时长限制，只有"连续 idleTimeout 没收到数据"才中断（慢速网络不会因为总耗时被砍掉）；
 * - 收到字节少于 Content-Length / Content-Range / HEAD 体积时按网络中断处理（可续传），而不是直接报校验失败；
 * - 网络错误、5xx、429、连接中断、半截结束自动重试（默认 4 次，退避 1s / 2s / 4s）；
 *   完整下载后 SHA-256 仍不对时删掉 .part 从头再试一次，还不对才是 verify 错误；
 * - 每个文件都按期望的 SHA-256 校验，临时文件在组件安装成功后才由调用方删除。
 *
 * 这里不 import Electron，单元测试用本地 HTTP 服务器直接驱动（tests/unit/transfer.spec.ts）。
 */

export type TransferErrorKind = 'network' | 'verify' | 'download'

export interface TransferRetry {
  /** 刚失败的是第几次尝试（从 1 开始） */
  attempt: number
  attempts: number
  /** 下次尝试之前等待的毫秒数 */
  delay: number
  reason: string
  /** 已经写入 .part 的字节数，下次从这里续传 */
  downloaded: number
}

export interface TransferOptions {
  url: string
  /** 期望的文件 SHA-256（小写） */
  sha256: string
  /** 临时文件路径；同一个 sha256 的多次尝试、多次启动共用 */
  part: string
  /** 已知的文件总大小（HEAD 拿到的），响应头里的长度优先 */
  size?: number
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** 已写入 / 可用的累计字节数（包含续传前就有的部分）和总大小；每次尝试开始时也会报告一次 */
  onBytes?: (bytes: number, total?: number) => void
  /** 从响应头得知总大小时回调（HEAD 没拿到体积时用来补进度） */
  onTotal?: (total: number) => void
  onRetry?: (info: TransferRetry) => void
  onLog?: (message: string) => void
  /** 默认 4 次（包含第一次） */
  attempts?: number
  /** 连续多久没有收到任何字节算超时；不是整个下载的总时长（默认 60s） */
  idleTimeout?: number
  /** 第一次重试前等一下，之后翻倍，最多 8s（默认 1s） */
  retryBaseDelay?: number
  /** 超过这个大小立即中止（防止异常响应写满磁盘） */
  maxSize?: number
  /** 测试用，默认 setTimeout */
  sleep?: (ms: number) => Promise<void>
}

export class TransferError extends Error {
  readonly kind: TransferErrorKind
  retryable: boolean
  /** 重试前要删掉 .part（例如完整下载后校验不对，续传没有意义） */
  discard: boolean
  /** 最终失败时 .part 里保留的字节数（可以续传）；中途的值是当次尝试已下载的字节数 */
  downloaded = 0
  /** 文件总字节数（已知时） */
  size?: number
  /** 最终抛出的错误里：一共尝试了几次 */
  attempts = 1

  constructor(
    kind: TransferErrorKind,
    message: string,
    opts: { retryable?: boolean; discard?: boolean; downloaded?: number; size?: number } = {},
  ) {
    super(message)
    this.name = 'TransferError'
    this.kind = kind
    this.retryable = opts.retryable ?? false
    this.discard = opts.discard ?? false
    this.downloaded = opts.downloaded ?? 0
    this.size = opts.size
  }
}

export const DEFAULT_TRANSFER_ATTEMPTS = 4
export const DEFAULT_IDLE_TIMEOUT = 60_000
export const DEFAULT_RETRY_BASE_DELAY = 1_000
const MAX_RETRY_DELAY = 8_000
/** 完整下载后 SHA-256 不对时最多再完整试一次（共两次完整下载） */
const MAX_VERIFY_RETRIES = 1

export interface ContentRange {
  start: number
  end: number
  total?: number
}

/** `Content-Range: bytes <start>-<end>/<total|*>`。格式不对返回 null */
export function parseContentRange(value: string | null): ContentRange | null {
  if (!value) return null
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(value.trim())
  if (!m) return null
  const start = Number(m[1])
  const end = Number(m[2])
  const total = m[3] === '*' ? undefined : Number(m[3])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return null
  if (total !== undefined && (!Number.isSafeInteger(total) || total <= end)) return null
  return total === undefined ? { start, end } : { start, end, total }
}

function headerSize(value: string | null): number | undefined {
  if (!value) return undefined
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

/** 从错误和它的 cause 链里取 code / message，去掉多行和过长的部分，不把整段堆栈给用户看 */
export function describeError(e: unknown): string {
  const seen = new Set<unknown>()
  const parts: string[] = []
  let cur: unknown = e
  for (let depth = 0; cur && typeof cur === 'object' && depth < 5 && !seen.has(cur); depth++) {
    seen.add(cur)
    const x = cur as { code?: unknown; message?: unknown; cause?: unknown }
    if (typeof x.code === 'string' && x.code && !parts.includes(x.code)) parts.push(x.code)
    if (typeof x.message === 'string' && x.message && x.message !== 'fetch failed' && !parts.includes(x.message)) {
      parts.push(x.message.split(/\r?\n/)[0].slice(0, 160))
    }
    cur = x.cause
  }
  const text = parts.join(': ').replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 240) : 'unknown error'
}

async function fileSize(path: string): Promise<number> {
  try {
    const s = await stat(path)
    return s.isFile() ? s.size : 0
  } catch {
    return 0
  }
}

async function hashFromFile(hash: Hash, path: string, bytes: number): Promise<void> {
  if (bytes <= 0) return
  const stream = createReadStream(path, { start: 0, end: bytes - 1 })
  for await (const chunk of stream) hash.update(chunk as Buffer)
}

/** 整个文件的 SHA-256（校验本地手动选择的文件时用） */
export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  const stream = createReadStream(path)
  for await (const chunk of stream) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function filesizeText(n: number | undefined): string {
  if (n === undefined) return 'unknown'
  return `${n} bytes`
}

interface AttemptContext {
  o: TransferOptions
  have: number
  total?: number
  hash: Hash
  fh?: FileHandle
  reader?: ReadableStreamDefaultReader<Uint8Array>
  controller: AbortController
  timedOut: boolean
  idleTimer?: NodeJS.Timeout
}

function armIdle(ctx: AttemptContext) {
  if (ctx.idleTimer) clearTimeout(ctx.idleTimer)
  const ms = ctx.o.idleTimeout ?? DEFAULT_IDLE_TIMEOUT
  ctx.idleTimer = setTimeout(() => {
    ctx.timedOut = true
    ctx.controller.abort()
  }, ms)
}

function failure(ctx: AttemptContext, kind: TransferErrorKind, message: string, extra: { retryable?: boolean; discard?: boolean } = {}) {
  return new TransferError(kind, message, { ...extra, downloaded: ctx.have, size: ctx.total })
}

/** 一次 HTTP 尝试；失败抛 TransferError，是否重试由 downloadResumable 决定 */
async function attemptDownload(o: TransferOptions): Promise<number> {
  await mkdir(dirname(o.part), { recursive: true })
  const maxSize = o.maxSize ?? Number.POSITIVE_INFINITY
  let have = await fileSize(o.part)
  let total = o.size
  if (total !== undefined) o.onTotal?.(total)

  if (have > maxSize) {
    await rm(o.part, { force: true })
    have = 0
  }
  // 上一次已经下完（比如第一个文件下完、第二个文件失败，或退出时正好下载完）：校验通过就不用再请求
  if (have > 0 && total !== undefined && have >= total) {
    if (have === total) {
      const digest = await sha256File(o.part)
      if (digest === o.sha256) {
        o.onBytes?.(have, total)
        return have
      }
      o.onLog?.(`partial file already has ${have} bytes but SHA-256 does not match; discarding`)
    }
    await rm(o.part, { force: true })
    have = 0
  }
  if (have > 0) o.onBytes?.(have, total)

  const ctx: AttemptContext = {
    o,
    have,
    total,
    hash: createHash('sha256'),
    controller: new AbortController(),
    timedOut: false,
  }
  const idleMs = o.idleTimeout ?? DEFAULT_IDLE_TIMEOUT
  const timeoutText = `timeout: no data for ${Math.round(idleMs / 100) / 10}s`
  try {
    const headers: Record<string, string> = { 'Accept-Encoding': 'identity' }
    if (have > 0) headers.Range = `bytes=${have}-`

    armIdle(ctx)
    let res: Response
    try {
      res = await o.fetch(o.url, { headers, signal: ctx.controller.signal, cache: 'no-store' })
    } catch (e) {
      if (ctx.timedOut) throw failure(ctx, 'network', timeoutText, { retryable: true })
      throw failure(ctx, 'network', `request failed: ${describeError(e)}`, { retryable: true })
    }

    if (res.status === 416) {
      await res.body?.cancel().catch(() => {})
      if (ctx.have > 0) {
        const digest = await sha256File(o.part)
        if (digest === o.sha256 && (ctx.total === undefined || ctx.have === ctx.total)) {
          ctx.total ??= ctx.have
          o.onTotal?.(ctx.total)
          o.onBytes?.(ctx.have, ctx.total)
          return ctx.have
        }
      }
      await rm(o.part, { force: true }).catch(() => {})
      ctx.have = 0
      throw failure(ctx, 'network', 'HTTP 416 (range not satisfiable)', { retryable: true })
    }
    if (!res.ok || !res.body) {
      const status = res.status
      await res.body?.cancel().catch(() => {})
      const retryable = status === 408 || status === 425 || status === 429 || status >= 500
      throw failure(ctx, 'network', `HTTP ${status} (${new URL(o.url).host})`, { retryable })
    }

    let append = ctx.have > 0
    if (res.status === 206) {
      const range = parseContentRange(res.headers.get('content-range'))
      // 我们要的是 bytes=<have>-：正常续传 start 必须等于 have；start 为 0 表示服务器从头发；其余位置都不能直接拼
      if (!range || (ctx.have === 0 && range.start !== 0) || (ctx.have > 0 && range.start !== 0 && range.start !== ctx.have)) {
        await res.body.cancel().catch(() => {})
        await rm(o.part, { force: true }).catch(() => {})
        ctx.have = 0
        throw failure(ctx, 'network', `invalid Content-Range (${res.headers.get('content-range') ?? 'missing'})`, { retryable: true })
      }
      if (range.start === 0 && ctx.have > 0) {
        // 服务器从头发，而不是从我们请求的位置：丢掉旧的部分从头写
        o.onLog?.(`server resumed from byte 0 instead of ${ctx.have}; restarting from the beginning`)
        ctx.have = 0
        append = false
      }
      if (range.total !== undefined) {
        if (total !== undefined && total !== range.total) {
          // 上游在两次请求之间换了文件（FFmpeg-Builds 每天重建、文件名不变）：旧的半截文件不能再用
          await res.body.cancel().catch(() => {})
          await rm(o.part, { force: true }).catch(() => {})
          ctx.have = 0
          ctx.total = range.total
          throw failure(ctx, 'network', `remote file changed while downloading (${total} -> ${range.total} bytes)`, {
            retryable: true,
          })
        }
        ctx.total = range.total
      }
    } else if (res.status === 200) {
      const len = headerSize(res.headers.get('content-length'))
      if (len !== undefined) {
        if (total !== undefined && total !== len) {
          o.onLog?.(`content-length ${len} differs from HEAD ${total}; using the response length`)
        }
        ctx.total = len
      }
      if (ctx.have > 0) {
        o.onLog?.(`server did not honor Range; restarting download from 0 (${ctx.have} bytes discarded)`)
        ctx.have = 0
      }
      append = false
    } else {
      await res.body.cancel().catch(() => {})
      throw failure(ctx, 'network', `unexpected HTTP ${res.status}`, { retryable: false })
    }
    if (ctx.total !== undefined) o.onTotal?.(ctx.total)

    if (append && ctx.have > 0) {
      try {
        await hashFromFile(ctx.hash, o.part, ctx.have)
      } catch (e) {
        throw failure(ctx, 'download', `cannot read partial file: ${describeError(e)}`, { retryable: false })
      }
      if (ctx.total !== undefined && ctx.have > ctx.total) {
        await rm(o.part, { force: true }).catch(() => {})
        ctx.have = 0
        throw failure(ctx, 'network', `partial file is larger than the remote file (${ctx.total} bytes)`, { retryable: true })
      }
    } else if (ctx.have === 0) {
      // 从头开始：之前的进度作废
      o.onBytes?.(0, ctx.total)
    }

    try {
      ctx.fh = await open(o.part, append ? 'a' : 'w')
    } catch (e) {
      throw failure(ctx, 'download', `cannot open ${o.part}: ${describeError(e)}`, { retryable: false })
    }

    ctx.reader = res.body.getReader()
    armIdle(ctx)
    for (;;) {
      let step: { done: boolean; value?: Uint8Array }
      try {
        step = await ctx.reader.read()
      } catch (e) {
        if (ctx.timedOut) throw failure(ctx, 'network', timeoutText, { retryable: true })
        throw failure(ctx, 'network', `connection interrupted: ${describeError(e)}`, { retryable: true })
      }
      if (step.done) break
      const value = step.value
      if (!value || value.byteLength === 0) continue
      armIdle(ctx)
      const nextHave = ctx.have + value.byteLength
      if (nextHave > maxSize) {
        ctx.controller.abort()
        throw failure(ctx, 'download', `file is larger than ${maxSize} bytes`, { retryable: false })
      }
      ctx.hash.update(value)
      let offset = 0
      while (offset < value.byteLength) {
        try {
          const w = await ctx.fh.write(value, offset, value.byteLength - offset)
          if (w.bytesWritten <= 0) throw new Error('write returned 0 bytes')
          offset += w.bytesWritten
        } catch (e) {
          ctx.have += offset
          throw failure(ctx, 'download', `write failed: ${describeError(e)}`, { retryable: false })
        }
      }
      ctx.have = nextHave
      o.onBytes?.(ctx.have, ctx.total)
    }

    await ctx.fh.close()
    ctx.fh = undefined
    ctx.reader.releaseLock()
    ctx.reader = undefined
    if (ctx.timedOut) throw failure(ctx, 'network', timeoutText, { retryable: true })
    if (ctx.total !== undefined && ctx.have < ctx.total) {
      throw failure(ctx, 'network', `connection closed after ${ctx.have} of ${ctx.total} bytes`, { retryable: true })
    }
    if (ctx.total !== undefined && ctx.have > ctx.total) {
      throw failure(ctx, 'network', `received ${ctx.have} bytes, more than the ${ctx.total} announced`, { retryable: true })
    }
    const digest = ctx.hash.digest('hex')
    if (digest !== o.sha256) {
      // 大小已知且已经收满：内容确实不对，重试时删掉从头来；大小未知：可能是被截断，保留 .part 试着续传
      const full = ctx.total !== undefined && ctx.have >= ctx.total
      throw failure(ctx, 'verify', `SHA-256 mismatch (${ctx.have} bytes; expected ${filesizeText(ctx.total ?? o.size)})`, {
        retryable: true,
        discard: full,
      })
    }
    if (ctx.total === undefined) {
      ctx.total = ctx.have
      o.onTotal?.(ctx.total)
    }
    o.onBytes?.(ctx.have, ctx.total)
    return ctx.have
  } finally {
    if (ctx.idleTimer) clearTimeout(ctx.idleTimer)
    if (ctx.reader) {
      try {
        await ctx.reader.cancel()
      } catch {
        // 已经结束或已中断
      }
      ctx.reader = undefined
    }
    if (ctx.fh) {
      await ctx.fh.close().catch(() => {})
      ctx.fh = undefined
    }
    ctx.controller.abort()
  }
}

/**
 * 下载一个组件文件到 o.part（可续传的临时文件），完成后校验 SHA-256。
 * 返回文件字节数；失败抛 TransferError（kind 和 ComponentsError 的 network / verify / download 对应）。
 * 失败时 .part 是否保留看 error.downloaded（已经由外层重新 stat 过）。
 */
export async function downloadResumable(o: TransferOptions): Promise<number> {
  const attempts = Math.max(1, o.attempts ?? DEFAULT_TRANSFER_ATTEMPTS)
  const baseDelay = o.retryBaseDelay ?? DEFAULT_RETRY_BASE_DELAY
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let verifyRetries = 0
  let last: TransferError | undefined
  let tried = 0
  for (let attempt = 1; attempt <= attempts; attempt++) {
    tried = attempt
    try {
      return await attemptDownload(o)
    } catch (e) {
      const err =
        e instanceof TransferError
          ? e
          : new TransferError('download', describeError(e), { retryable: false, downloaded: await fileSize(o.part) })
      last = err
      if (err.discard) await rm(o.part, { force: true }).catch(() => {})
      if (!err.retryable) break
      if (err.kind === 'verify') {
        if (verifyRetries >= MAX_VERIFY_RETRIES) break
        verifyRetries++
      }
      if (attempt >= attempts) break
      const kept = await fileSize(o.part)
      err.downloaded = kept
      const delay = Math.min(MAX_RETRY_DELAY, baseDelay * 2 ** (attempt - 1))
      o.onRetry?.({ attempt, attempts, delay, reason: err.message, downloaded: kept })
      if (delay > 0) await sleep(delay)
    }
  }
  const err = last ?? new TransferError('download', 'download failed', { retryable: false })
  err.attempts = tried
  err.downloaded = await fileSize(o.part)
  throw err
}

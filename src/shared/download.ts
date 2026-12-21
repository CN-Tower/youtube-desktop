/**
 * 视频下载的纯函数（specs/2026-12-17-download-videos.md，下文"download x.y"）：类型、下载地址规范化、yt-dlp 参数、输出解析、
 * 错误分类、代理转换、Cookie 序列化、格式汇总，以及管理页和本地播放用到的 Range 解析、筛选排序、画质标签、续播位置、
 * 本地播放页地址、下载记录校验。
 * 主进程、页面和单元测试共用，不依赖 Node、Electron 和 DOM。
 */
import { classify, YOUTUBE_ORIGIN } from './urls'

// =============================================================================
// 类型（download 8）
// =============================================================================

export const DOWNLOAD_QUALITIES = ['best', '2160', '1440', '1080', '720', '480', '360', 'audio-m4a', 'audio-mp3'] as const
export type DownloadQuality = (typeof DOWNLOAD_QUALITIES)[number]
export const DEFAULT_QUALITY: DownloadQuality = '1080'
/** 按分辨率选的画质，从高到低（download 7.3） */
export const VIDEO_TIERS = [2160, 1440, 1080, 720, 480, 360] as const

export type DownloadState = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'canceled'
export type DownloadPhase = 'extract' | 'video' | 'audio' | 'post'

/**
 * 错误码（download 7.7）。dir：保存目录不存在或不可写（download 13）；
 * components：组件未安装或已被清单关闭；low-space：磁盘空间可能不足（只在开始前提示，download 8）
 */
export const DOWNLOAD_ERROR_CODES = [
  'bot-check',
  'login-required',
  'unavailable',
  'live',
  'drm',
  'http-403',
  'extractor',
  'js-runtime',
  'network',
  'disk',
  'ffmpeg',
  'dir',
  'components',
  'unknown',
] as const
export type DownloadErrorCode = (typeof DOWNLOAD_ERROR_CODES)[number]

export type DownloadKind = 'video' | 'audio'

/** 主进程保存的任务记录（userData/downloads.json） */
export interface DownloadRecord {
  /** 16 位十六进制随机数 */
  id: string
  videoId: string
  title: string
  channel: string
  durationSec: number
  quality: DownloadQuality
  state: DownloadState
  /** 失败时的错误码（7.7） */
  error?: DownloadErrorCode
  /** 失败时 yt-dlp 的最后一条 ERROR 行（截断），列表里可以展开查看 */
  errorDetail?: string
  /** 完成后的文件路径，只在主进程里使用 */
  filePath?: string
  /** 保存目录：任务创建时确定，之后改了设置也在原目录续传，只在主进程里使用 */
  dir?: string
  /** 文件名序号：同一视频再次下载时文件名加" (2)"等后缀，避免和已下载的文件重名；1 为不加 */
  tag: number
  bytesTotal?: number
  /** 完成后的文件大小 */
  fileSize?: number
  /** 视频 / 纯音频，由画质决定 */
  kind: DownloadKind
  /** 实际下载到的宽高（YTDC_INFO），管理页按短边显示画质 */
  width?: number
  height?: number
  createdAt: number
  finishedAt?: number
  /** 本地播放进度（秒），看完后清零 */
  positionSec?: number
  watched?: boolean
  lastPlayedAt?: number
}

/** 推送给页面的任务：不含文件路径，只带显示需要的字段 */
export interface DownloadTask extends Omit<DownloadRecord, 'filePath' | 'dir' | 'tag'> {
  phase?: DownloadPhase
  /** 0~1，未知时为空 */
  progress?: number
  /** 字节 / 秒 */
  speed?: number
  /** 剩余秒数 */
  eta?: number
  /** 已完成的任务：文件是否还在 */
  fileExists?: boolean
  /** 有本地缩略图（download:thumb 能返回） */
  hasThumb?: boolean
}

export function isDownloadQuality(v: unknown): v is DownloadQuality {
  return typeof v === 'string' && (DOWNLOAD_QUALITIES as readonly string[]).includes(v)
}

export function isAudioQuality(q: DownloadQuality): q is 'audio-m4a' | 'audio-mp3' {
  return q === 'audio-m4a' || q === 'audio-mp3'
}

export function qualityKind(q: DownloadQuality): DownloadKind {
  return isAudioQuality(q) ? 'audio' : 'video'
}

const RECORD_ID_RE = /^[a-f0-9]{16}$/
export function isRecordId(v: unknown): v is string {
  return typeof v === 'string' && RECORD_ID_RE.test(v)
}

/** 进行中（占着队列或进程）的状态 */
export function isActiveState(s: DownloadState) {
  return s === 'queued' || s === 'running' || s === 'paused'
}

// =============================================================================
// 下载地址规范化（download 5.2）
// =============================================================================

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

export function isVideoId(v: unknown): v is string {
  return typeof v === 'string' && VIDEO_ID_RE.test(v)
}

export function watchUrl(videoId: string) {
  return `${YOUTUBE_ORIGIN}/watch?v=${videoId}`
}

/**
 * 页面传来的地址只当作线索：classify 为 video，取出视频 ID（/watch?v=、/shorts/、/live/），
 * 重建为 https://www.youtube.com/watch?v=ID，丢掉 list、t 等全部参数。只有 list 没有 v 的播放列表地址拒绝。
 */
export function downloadTarget(raw: unknown): { videoId: string; url: string } | null {
  if (typeof raw !== 'string') return null
  const c = classify(raw)
  if (c.kind !== 'video') return null
  let u: URL
  try {
    u = new URL(c.url)
  } catch {
    return null
  }
  let id: string | null = null
  if (u.pathname === '/watch') id = u.searchParams.get('v')
  else {
    const seg = u.pathname.split('/').filter(Boolean)
    if ((seg[0] === 'shorts' || seg[0] === 'live') && seg[1]) id = seg[1]
  }
  if (!isVideoId(id)) return null
  return { videoId: id, url: watchUrl(id) }
}

// =============================================================================
// yt-dlp 参数（download 7.1、7.3）
// =============================================================================

export interface CommonArgsOptions {
  /** --cache-dir：userData/components/cache */
  cacheDir: string
  /** JS 运行时（以 Node 模式运行的 Electron）的可执行文件路径（7.2） */
  jsRuntime: string
  /** ffmpeg、ffprobe 所在目录 */
  ffmpegDir: string
  /** --proxy 的值，空字符串为直连（7.5） */
  proxy: string
  /** 导出的登录 Cookie 文件（7.6），默认不传 */
  cookiesFile?: string
}

export interface DownloadArgsOptions extends CommonArgsOptions {
  /** 重建后的视频地址（downloadTarget） */
  url: string
  quality: DownloadQuality
  /** 保存目录 */
  dir: string
  /** 文件名序号（DownloadRecord.tag） */
  tag: number
  /** 缩略图目录：userData/downloads/thumbs */
  thumbDir: string
  /** 记录 ID，缩略图用它命名 */
  recordId: string
}

/** 输出文件名（不含扩展名）：按字节截断标题，给 Windows 的路径长度留余量 */
export function outputStem(tag: number) {
  return `%(title).150B [%(id)s]${tagSuffix(tag)}`
}

function tagSuffix(tag: number) {
  return tag > 1 ? ` (${Math.floor(tag)})` : ''
}

/** 文件名里标识这个任务的部分（"[ID] (2)."），用来找出任务的中间文件、判断文件名是否已被占用 */
export function taskFileMarker(videoId: string, tag: number) {
  return `[${videoId}]${tagSuffix(tag)}.`
}

/** 取消任务时要删除的文件：文件名里带这个任务的标识（中间文件、合并前的音视频、移动前的缩略图） */
export function isTaskFile(name: string, videoId: string, tag: number) {
  return name.includes(taskFileMarker(videoId, tag))
}

/** 下载和探测共用的参数（7.1 前半） */
export function commonArgs(o: CommonArgsOptions): string[] {
  const args = [
    // 不读用户自己的 yt-dlp 配置和插件
    '--ignore-config',
    '--no-plugin-dirs',
    '--cache-dir',
    o.cacheDir,
    // 只有 Deno 默认启用，先清掉再指定（7.2）
    '--no-js-runtimes',
    '--js-runtimes',
    `node:${o.jsRuntime}`,
    '--ffmpeg-location',
    o.ffmpegDir,
    '--proxy',
    o.proxy,
  ]
  if (o.cookiesFile) args.push('--cookies', o.cookiesFile)
  // classify 保留了 list 参数，downloadTarget 已经去掉，这里再兜一层
  args.push('--no-playlist', '--color', 'never')
  return args
}

/** 画质参数（7.3），所有画质都加 --embed-metadata */
export function qualityArgs(q: DownloadQuality): string[] {
  if (q === 'audio-m4a') return ['-f', 'ba[ext=m4a]/ba', '-x', '--audio-format', 'm4a', '--embed-thumbnail', '--embed-metadata']
  if (q === 'audio-mp3') return ['-f', 'ba', '-x', '--audio-format', 'mp3', '--audio-quality', '0', '--embed-thumbnail', '--embed-metadata']
  const res = q === 'best' ? 'res' : `res:${q}`
  return ['-f', 'bv*+ba/b', '-S', `${res},vcodec:h264,acodec:aac`, '--merge-output-format', 'mp4', '--embed-metadata']
}

/** 输出前缀（7.4）：stdout / stderr 里只认带这些前缀的行 */
export const LINE_PREFIX = { info: 'YTDC_INFO ', progress: 'YTDC_P ', postprocess: 'YTDC_PP ', file: 'YTDC_FILE ' } as const

/** 下载参数（7.1）。地址放在 -- 之后，不会被当成选项 */
export function buildArgs(o: DownloadArgsOptions): string[] {
  return [
    ...commonArgs(o),
    '--no-mtime',
    '--windows-filenames',
    '--newline',
    '--progress',
    '--progress-delta',
    '0.5',
    // -O 默认带 --simulate，显式取消；-O 也默认带 --quiet，所以要 --progress
    '--no-simulate',
    ...qualityArgs(o.quality),
    '-P',
    o.dir,
    '-o',
    `${outputStem(o.tag)}.%(ext)s`,
    // 缩略图写到 userData 下，用记录 ID 命名（10.4）
    '--write-thumbnail',
    '--convert-thumbnails',
    'jpg',
    '-P',
    `thumbnail:${o.thumbDir}`,
    '-o',
    `thumbnail:${o.recordId}.%(ext)s`,
    '--progress-template',
    `download:${LINE_PREFIX.progress}%(progress.{status,downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta,fragment_index,fragment_count})j %(info.format_id)j`,
    '--progress-template',
    `postprocess:${LINE_PREFIX.postprocess}%(progress.{status,postprocessor})j`,
    '-O',
    `video:${LINE_PREFIX.info}%(.{id,title,channel,duration,live_status,format_id,filesize_approx,width,height})j`,
    '-O',
    `after_move:${LINE_PREFIX.file}%(filepath)j`,
    '--',
    o.url,
  ]
}

/** 探测参数：同一套公共参数加 -J（5.1） */
export function buildProbeArgs(o: CommonArgsOptions & { url: string }): string[] {
  return [...commonArgs(o), '-J', '--', o.url]
}

/** 记录命令行时去掉 --cookies、--proxy 的值（download 15） */
export function redactArgs(args: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    out.push(args[i])
    if ((args[i] === '--cookies' || args[i] === '--proxy') && i + 1 < args.length) {
      out.push('<redacted>')
      i++
    }
  }
  return out
}

// =============================================================================
// 输出解析与进度（download 7.4）
// =============================================================================

export interface YtdcInfo {
  id?: string
  title?: string
  channel?: string
  duration?: number
  live_status?: string
  format_id?: string
  filesize_approx?: number
  width?: number
  height?: number
}

export interface YtdcProgress {
  status?: string
  downloaded_bytes?: number
  total_bytes?: number
  total_bytes_estimate?: number
  speed?: number
  eta?: number
  fragment_index?: number
  fragment_count?: number
}

export type OutputLine =
  | { kind: 'info'; info: YtdcInfo }
  | { kind: 'progress'; progress: YtdcProgress; formatId: string }
  | { kind: 'postprocess'; status: string; postprocessor: string }
  | { kind: 'file'; path: string }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * 解析一行输出。yt-dlp 把 download 进度写到 stdout，postprocess 进度写到 stderr（2026-12-17 实测），两边都要解析。
 * 缺少的字段在 JSON 里直接省略，不是 null。
 */
export function parseLine(line: string): OutputLine | null {
  const text = line.trimEnd()
  if (text.startsWith(LINE_PREFIX.progress)) {
    // YTDC_P {"status": ...} "135"
    const body = text.slice(LINE_PREFIX.progress.length)
    const end = body.lastIndexOf('} ')
    if (end < 0) return null
    const p = parseJson(body.slice(0, end + 1))
    if (!p || typeof p !== 'object') return null
    const fid = parseJson(body.slice(end + 2))
    const r = p as Record<string, unknown>
    const progress: YtdcProgress = {
      status: str(r.status),
      downloaded_bytes: num(r.downloaded_bytes),
      total_bytes: num(r.total_bytes),
      total_bytes_estimate: num(r.total_bytes_estimate),
      speed: num(r.speed),
      eta: num(r.eta),
      fragment_index: num(r.fragment_index),
      fragment_count: num(r.fragment_count),
    }
    return { kind: 'progress', progress, formatId: typeof fid === 'string' ? fid : '' }
  }
  if (text.startsWith(LINE_PREFIX.postprocess)) {
    const p = parseJson(text.slice(LINE_PREFIX.postprocess.length)) as Record<string, unknown> | undefined
    if (!p || typeof p !== 'object') return null
    return { kind: 'postprocess', status: str(p.status) ?? '', postprocessor: str(p.postprocessor) ?? '' }
  }
  if (text.startsWith(LINE_PREFIX.info)) {
    const p = parseJson(text.slice(LINE_PREFIX.info.length)) as Record<string, unknown> | undefined
    if (!p || typeof p !== 'object') return null
    return {
      kind: 'info',
      info: {
        id: str(p.id),
        title: str(p.title),
        channel: str(p.channel),
        duration: num(p.duration),
        live_status: str(p.live_status),
        format_id: str(p.format_id),
        filesize_approx: num(p.filesize_approx),
        width: num(p.width),
        height: num(p.height),
      },
    }
  }
  if (text.startsWith(LINE_PREFIX.file)) {
    const p = parseJson(text.slice(LINE_PREFIX.file.length))
    return typeof p === 'string' && p ? { kind: 'file', path: p } : null
  }
  return null
}

interface StreamProgress {
  downloaded: number
  total?: number
  finished: boolean
}

/** 一个任务的进度累计（每次启动 yt-dlp 新建一个） */
export interface ProgressTracker {
  audioOnly: boolean
  /** YTDC_INFO 的 format_id 按 + 拆开：视频在前、音频在后 */
  formats: string[]
  totalEstimate?: number
  streams: Map<string, StreamProgress>
  current: string
  /** 续传时已经下载完、被 yt-dlp 跳过的前面几条流的字节数（估算） */
  skippedBytes: number
  post: boolean
  speed?: number
  eta?: number
  fragments?: { index: number; count: number }
}

export function createProgressTracker(audioOnly: boolean): ProgressTracker {
  return { audioOnly, formats: [], streams: new Map(), current: '', skippedBytes: 0, post: false }
}

/** 把一行解析结果计入进度 */
export function trackLine(t: ProgressTracker, line: OutputLine) {
  if (line.kind === 'info') {
    t.formats = (line.info.format_id ?? '').split('+').filter(Boolean)
    t.totalEstimate = line.info.filesize_approx && line.info.filesize_approx > 0 ? line.info.filesize_approx : undefined
    return
  }
  if (line.kind === 'postprocess') {
    if (line.status === 'started' && line.postprocessor !== 'MoveFiles' && line.postprocessor !== 'ThumbnailsConvertor') t.post = true
    return
  }
  if (line.kind !== 'progress') return
  const p = line.progress
  const id = line.formatId
  if (id !== t.current) {
    t.current = id
    // 续传时前面的流已经下载完，yt-dlp 不再输出它的进度：当作已完成，字节数按总估计减去当前流估算
    const index = t.formats.indexOf(id)
    if (index > 0 && !t.streams.has(t.formats[index - 1]) && t.totalEstimate) {
      const total = p.total_bytes ?? p.total_bytes_estimate ?? 0
      t.skippedBytes = Math.max(0, t.totalEstimate - total)
    }
  }
  const total = p.total_bytes ?? p.total_bytes_estimate
  t.streams.set(id, { downloaded: p.downloaded_bytes ?? 0, total: total && total > 0 ? total : undefined, finished: p.status === 'finished' })
  t.speed = p.status === 'downloading' ? p.speed : undefined
  t.eta = p.status === 'downloading' ? p.eta : undefined
  t.fragments = p.fragment_index && p.fragment_count ? { index: p.fragment_index, count: p.fragment_count } : undefined
  // 新的一条流开始下载，说明前面已经不在后处理
  if (p.status === 'downloading') t.post = false
}

export interface ProgressSnapshot {
  phase: DownloadPhase
  progress?: number
  speed?: number
  eta?: number
}

/**
 * 总进度：已完成的流的字节数加上当前流的已下载字节数，除以 YTDC_INFO 的总体积估计；
 * 没有估计值时用已知各流的总字节数之和；都没有时用分片序号估算。合并 / 后处理阶段为 1。
 */
export function aggregateProgress(t: ProgressTracker): ProgressSnapshot {
  if (t.post) return { phase: 'post', progress: 1 }
  if (!t.current) return { phase: 'extract' }
  const index = t.formats.indexOf(t.current)
  const phase: DownloadPhase = t.audioOnly ? 'audio' : t.formats.length > 1 ? (index > 0 ? 'audio' : 'video') : 'video'
  let done = t.skippedBytes
  let knownTotal = t.skippedBytes
  // 还在下载、又没有总字节数的流（分片下载常见）：已知总数不可信，改用分片序号估算
  let unknownTotal = false
  for (const s of t.streams.values()) {
    done += s.finished ? (s.total ?? s.downloaded) : s.downloaded
    if (s.total) knownTotal += s.total
    else if (s.finished) knownTotal += s.downloaded
    else unknownTotal = true
  }
  const denominator = t.totalEstimate ?? (!unknownTotal && knownTotal > 0 ? knownTotal : undefined)
  let progress: number | undefined
  if (denominator) progress = done / denominator
  else if (t.fragments) progress = t.fragments.index / t.fragments.count
  if (progress !== undefined) progress = Math.max(0, Math.min(progress, 0.999))
  return { phase, progress, speed: t.speed, eta: t.eta }
}

// =============================================================================
// 错误分类（download 7.7）
// =============================================================================

/** 按优先级从上到下匹配；YouTube 改了措辞时只改这里，并补 tests/unit/download.spec.ts 的样例 */
const ERROR_RULES: { code: DownloadErrorCode; re: RegExp }[] = [
  { code: 'bot-check', re: /not a bot/i },
  { code: 'login-required', re: /confirm your age|age[- ]restricted|members[- ]only|channel'?s members|join this channel|private video|this video is private|requires? (?:authentication|login)|sign in to view/i },
  { code: 'live', re: /live event will begin|premieres in|is (?:a |currently )?live|live stream|is_live|is_upcoming/i },
  { code: 'drm', re: /drm protected|\bDRM\b/i },
  { code: 'unavailable', re: /video unavailable|not available in your country|not made this video available|has been removed|no longer available|this video is not available|video is unavailable|account associated with this video has been terminated/i },
  { code: 'js-runtime', re: /javascript runtime|js runtime/i },
  { code: 'disk', re: /no space left|errno 28|permission denied|errno 13|read-only file system|disk quota/i },
  { code: 'ffmpeg', re: /ffmpeg not found|ffprobe not found|ffmpeg is not installed|postprocessing:|conversion failed|ffmpeg exited/i },
  { code: 'http-403', re: /http error 403|403: forbidden/i },
  {
    code: 'extractor',
    re: /unable to extract|signature extraction failed|n challenge|nsig|requested format is not available|failed to (?:parse|decrypt)|player response/i,
  },
  {
    code: 'network',
    re: /timed out|unable to download|tunnel connection failed|getaddrinfo|connection refused|connection reset|network is unreachable|failed to establish|remote end closed|proxyerror|unable to connect to proxy|ssl|name or service not known|temporary failure in name resolution|incomplete ?read/i,
  },
]

export interface ClassifiedError {
  code: DownloadErrorCode
  /** 最后一条 ERROR 行，截断到 300 字符 */
  line: string
}

/** 从 stderr 末尾的若干行归纳错误码：先看 ERROR: 行，没有时看全部行 */
export function classifyError(lines: readonly string[]): ClassifiedError {
  const errors = lines.map((l) => l.trim()).filter((l) => l.startsWith('ERROR:'))
  const last = (errors[errors.length - 1] ?? '').slice(0, 300)
  const scan = errors.length ? errors : lines
  const text = scan.join('\n')
  for (const rule of ERROR_RULES) {
    if (rule.re.test(text)) return { code: rule.code, line: last }
  }
  return { code: 'unknown', line: last }
}

/** 这些错误说明组件可能需要更新，失败后立即检查一次组件清单（7.7） */
export function suggestsComponentUpdate(code: DownloadErrorCode) {
  return code === 'http-403' || code === 'extractor'
}

// =============================================================================
// 代理（download 7.5）
// =============================================================================

/**
 * Chromium resolveProxy 的结果（PAC 格式）转成 yt-dlp 的 --proxy。空字符串为直连。
 * SOCKS / SOCKS5 用 socks5h，由代理解析域名，和 Chromium 的行为一致，避免本地 DNS 污染。
 */
export function proxyFromPac(pac: string): string {
  const first = (pac ?? '').split(';')[0]?.trim() ?? ''
  const m = /^([A-Za-z0-9]+)(?:\s+(\S+))?$/.exec(first)
  if (!m) return ''
  const type = m[1].toUpperCase()
  const host = m[2]
  if (type === 'DIRECT' || !host) return ''
  if (type === 'PROXY') return `http://${host}`
  if (type === 'HTTPS') return `https://${host}`
  if (type === 'SOCKS' || type === 'SOCKS5') return `socks5h://${host}`
  if (type === 'SOCKS4') return `socks4://${host}`
  return ''
}

// =============================================================================
// 登录 Cookie（download 7.6）
// =============================================================================

export interface CookieLike {
  name: string
  value: string
  domain?: string
  hostOnly?: boolean
  path?: string
  secure?: boolean
  httpOnly?: boolean
  session?: boolean
  expirationDate?: number
}

/** 只导出 youtube.com 域（不导出 google.com 等其它域） */
export function isYouTubeCookieDomain(domain: string | undefined) {
  const d = (domain ?? '').replace(/^\./, '').toLowerCase()
  return d === 'youtube.com' || d.endsWith('.youtube.com')
}

/**
 * 转成 Netscape cookies.txt：hostOnly 的域名前不加点、第二列为 FALSE；会话 Cookie 的过期时间写 0；
 * httpOnly 的行加 #HttpOnly_ 前缀。值里带制表符、换行的跳过（会破坏格式）。
 */
export function toNetscapeCookies(cookies: readonly CookieLike[]): string {
  const lines = ['# Netscape HTTP Cookie File', '']
  for (const c of cookies) {
    if (!isYouTubeCookieDomain(c.domain)) continue
    if (/[\t\r\n]/.test(`${c.name}${c.value}${c.path ?? ''}`)) continue
    const bare = (c.domain ?? '').replace(/^\./, '')
    const domain = c.hostOnly ? bare : `.${bare}`
    const expires = c.session || !c.expirationDate ? 0 : Math.floor(c.expirationDate)
    const fields = [
      `${c.httpOnly ? '#HttpOnly_' : ''}${domain}`,
      c.hostOnly ? 'FALSE' : 'TRUE',
      c.path || '/',
      c.secure ? 'TRUE' : 'FALSE',
      String(expires),
      c.name,
      c.value,
    ]
    lines.push(fields.join('\t'))
  }
  return `${lines.join('\n')}\n`
}

// =============================================================================
// 探测结果汇总（download 5.1、7.3）
// =============================================================================

export interface QualityInfo {
  available: boolean
  /** 大约体积（字节），没有体积字段时为空 */
  size?: number
}

export type QualityTable = Record<DownloadQuality, QualityInfo>

export type ProbeResult =
  | {
      ok: true
      videoId: string
      title: string
      channel: string
      durationSec: number
      /** 正在直播或未开播：不能下载 */
      live: boolean
      /** 最高画质的短边（"最高画质（2160p）"） */
      maxHeight?: number
      qualities: QualityTable
    }
  | { ok: false; error: DownloadErrorCode }

interface FormatLike {
  format_id?: unknown
  ext?: unknown
  vcodec?: unknown
  acodec?: unknown
  width?: unknown
  height?: unknown
  filesize?: unknown
  filesize_approx?: unknown
  protocol?: unknown
  tbr?: unknown
  abr?: unknown
}

const sizeOf = (f: FormatLike) => num(f.filesize) ?? num(f.filesize_approx)
/** 分辨率按短边计算（yt-dlp 的 res 也是这样），竖屏 1080×1920 也算 1080p */
function shortEdge(f: FormatLike) {
  const w = num(f.width)
  const h = num(f.height)
  if (w && h) return Math.min(w, h)
  return h ?? w
}
const isVideoFormat = (f: FormatLike) => typeof f.vcodec === 'string' && f.vcodec !== 'none' && f.protocol !== 'mhtml' && !!shortEdge(f)
const isAudioFormat = (f: FormatLike) =>
  typeof f.acodec === 'string' && f.acodec !== 'none' && (f.vcodec === 'none' || f.vcodec === undefined) && !String(f.format_id ?? '').includes('-drc')

/** 同一分辨率下 yt-dlp 会选的视频流：H.264 优先，再按带宽；有体积字段的优先 */
function pickVideo(formats: FormatLike[], res: number) {
  const same = formats.filter((f) => shortEdge(f) === res)
  const score = (f: FormatLike) => (String(f.vcodec).startsWith('avc1') ? 2 : 0) + (sizeOf(f) ? 1 : 0)
  return same.sort((a, b) => score(b) - score(a) || (num(b.tbr) ?? 0) - (num(a.tbr) ?? 0))[0]
}

/** 最好的 M4A（AAC）音频流 */
function pickM4a(formats: FormatLike[]) {
  return formats
    .filter((f) => isAudioFormat(f) && (f.ext === 'm4a' || String(f.acodec).startsWith('mp4a')) && String(f.acodec).startsWith('mp4a'))
    .sort((a, b) => (num(b.abr) ?? num(b.tbr) ?? sizeOf(b) ?? 0) - (num(a.abr) ?? num(a.tbr) ?? sizeOf(a) ?? 0))[0]
}

function emptyTable(): QualityTable {
  const t = {} as QualityTable
  for (const q of DOWNLOAD_QUALITIES) t[q] = { available: false }
  return t
}

/**
 * yt-dlp -J 的结果汇总成每个画质"是否可用"和"大约体积"。
 * 画质 N 可用：有短边在 (下一档, N] 之间的视频流（-S res:N 会选不超过 N 的最高分辨率，没有这一档时选到的和下一档相同）。
 * 体积：这个分辨率上 H.264 优先的视频流加上最好的 M4A 音频流。这是估算，实际选哪个格式以 yt-dlp 为准。
 */
export function summarizeFormats(info: unknown): QualityTable {
  const table = emptyTable()
  const raw = (info as { formats?: unknown } | null)?.formats
  const formats = Array.isArray(raw) ? (raw.filter((f) => f && typeof f === 'object') as FormatLike[]) : []
  const videos = formats.filter(isVideoFormat)
  const audios = formats.filter(isAudioFormat)
  const m4a = pickM4a(formats)
  const audioSize = m4a ? sizeOf(m4a) : undefined
  // 选到的视频流本身带音频（如 360p 的 18 号格式）时 yt-dlp 不再合并音频流（2026-12-17 实测），不加音频体积
  const hasAudio = (f?: FormatLike) => !!f && typeof f.acodec === 'string' && f.acodec !== 'none'
  const sizeWithAudio = (v?: FormatLike) => {
    const vs = v && sizeOf(v)
    if (vs === undefined) return undefined
    return hasAudio(v) ? vs : vs + (audioSize ?? 0)
  }
  const resList = [...new Set(videos.map((f) => shortEdge(f)!))].sort((a, b) => b - a)

  for (let i = 0; i < VIDEO_TIERS.length; i++) {
    const n = VIDEO_TIERS[i]
    const lower = VIDEO_TIERS[i + 1] ?? 0
    const res = resList.find((r) => r <= n && r > lower)
    if (res === undefined) continue
    const v = pickVideo(videos, res)
    table[String(n) as DownloadQuality] = { available: true, size: sizeWithAudio(v) }
  }
  // 360p 这一档：没有 (240, 360] 的流时，-S res:360 会选更低的分辨率，也算可用
  if (!table['360'].available && resList.some((r) => r <= 360)) {
    const v = pickVideo(videos, resList.find((r) => r <= 360)!)
    table['360'] = { available: true, size: sizeWithAudio(v) }
  }
  if (resList.length) {
    const v = pickVideo(videos, resList[0])
    table.best = { available: true, size: sizeWithAudio(v) }
  } else if (formats.some((f) => isAudioFormat(f) || (typeof f.vcodec === 'string' && f.vcodec !== 'none'))) {
    // 只有合并好的单文件格式（没有宽高字段）时 bv*+ba/b 退回 b
    table.best = { available: true }
  }
  if (audios.length) {
    table['audio-m4a'] = { available: true, size: audioSize }
    table['audio-mp3'] = { available: true }
  }
  return table
}

/** 探测结果里的视频基本信息 */
export function probeSummary(info: unknown): Extract<ProbeResult, { ok: true }> | null {
  if (!info || typeof info !== 'object') return null
  const r = info as Record<string, unknown>
  const videoId = str(r.id)
  if (!isVideoId(videoId)) return null
  const qualities = summarizeFormats(info)
  const videos = Array.isArray(r.formats) ? (r.formats as FormatLike[]).filter((f) => f && typeof f === 'object' && isVideoFormat(f)) : []
  const maxHeight = videos.length ? Math.max(...videos.map((f) => shortEdge(f) ?? 0)) || undefined : undefined
  const live = r.live_status === 'is_live' || r.live_status === 'is_upcoming' || r.is_live === true
  return {
    ok: true,
    videoId,
    title: str(r.title) ?? '',
    channel: str(r.channel) ?? str(r.uploader) ?? '',
    durationSec: num(r.duration) ?? 0,
    live,
    maxHeight,
    qualities,
  }
}

// =============================================================================
// 本地播放：Range（download 11.2）
// =============================================================================

export type RangeResult = { status: 200 } | { status: 206; start: number; end: number } | { status: 416 }

/**
 * 解析 Range 请求头。没有 Range、格式不对、多段 Range 时按整个文件返回 200（Chromium 的媒体请求只用单段）；
 * 超出文件大小返回 416。
 */
export function parseRange(header: string | null | undefined, size: number): RangeResult {
  if (!header) return { status: 200 }
  const m = /^\s*bytes\s*=\s*(.+)$/i.exec(header)
  if (!m) return { status: 200 }
  const spec = m[1].trim()
  if (spec.includes(',')) return { status: 200 }
  const r = /^(\d*)\s*-\s*(\d*)$/.exec(spec)
  if (!r || (!r[1] && !r[2])) return { status: 200 }
  if (!r[1]) {
    // bytes=-n：最后 n 个字节
    const n = Number(r[2])
    if (n <= 0 || size <= 0) return { status: 416 }
    return { status: 206, start: Math.max(0, size - n), end: size - 1 }
  }
  const start = Number(r[1])
  const end = r[2] ? Number(r[2]) : size - 1
  if (r[2] && end < start) return { status: 200 }
  if (start >= size) return { status: 416 }
  return { status: 206, start, end: Math.min(end, size - 1) }
}

/** 本地播放协议返回的文件类型（扩展名白名单，download 11.2） */
export const MEDIA_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  webm: 'video/webm',
}

/** "用系统播放器打开"允许的扩展名（download 12） */
export const OPEN_FILE_EXTS = new Set(['mp4', 'm4a', 'mp3', 'mkv', 'webm'])

/** 文件扩展名（小写，不带点），路径分隔符 / 和 \ 都认 */
export function fileExt(path: string) {
  const name = path.split(/[\\/]/).pop() ?? ''
  const m = /\.([A-Za-z0-9]+)$/.exec(name)
  return m ? m[1].toLowerCase() : ''
}

// =============================================================================
// 管理页：搜索、筛选、排序、画质标签（download 10.3）
// =============================================================================

export type LibraryKind = 'all' | 'video' | 'audio'
export type LibrarySort = 'recent' | 'played' | 'title' | 'size' | 'duration'

type LibraryItem = Pick<DownloadTask, 'title' | 'channel' | 'kind' | 'createdAt' | 'finishedAt' | 'lastPlayedAt' | 'fileSize' | 'durationSec'>

/** 忽略大小写，先做 NFKC 规范化，全角半角都能搜到 */
export function normalizeSearch(text: string) {
  return text.normalize('NFKC').toLowerCase().trim()
}

export function filterLibrary<T extends LibraryItem>(items: readonly T[], opts: { query?: string; kind?: LibraryKind }): T[] {
  const q = normalizeSearch(opts.query ?? '')
  const words = q.split(/\s+/).filter(Boolean)
  return items.filter((it) => {
    if (opts.kind && opts.kind !== 'all' && it.kind !== opts.kind) return false
    if (!words.length) return true
    const hay = normalizeSearch(`${it.title} ${it.channel}`)
    return words.every((w) => hay.includes(w))
  })
}

export function sortLibrary<T extends LibraryItem>(items: readonly T[], sort: LibrarySort): T[] {
  const recent = (it: T) => it.finishedAt ?? it.createdAt
  const out = [...items]
  const by: Record<LibrarySort, (a: T, b: T) => number> = {
    recent: (a, b) => recent(b) - recent(a),
    // 没播放过的排在后面，按下载时间
    played: (a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || recent(b) - recent(a),
    title: (a, b) => a.title.localeCompare(b.title) || recent(b) - recent(a),
    size: (a, b) => (b.fileSize ?? 0) - (a.fileSize ?? 0) || recent(b) - recent(a),
    duration: (a, b) => b.durationSec - a.durationSec || recent(b) - recent(a),
  }
  return out.sort(by[sort])
}

const LABEL_TIERS = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320]

/** 分辨率标签：按短边，2160 及以上显示 4K / 8K；音频为 M4A / MP3 */
export function resolutionLabel(width?: number, height?: number): string {
  const short = width && height ? Math.min(width, height) : (height ?? width)
  if (!short) return ''
  // 电影比例的视频短边不是整档（1920×1036），按 0.9 倍取最接近的一档
  const tier = [...LABEL_TIERS].reverse().find((t) => short >= t * 0.9) ?? short
  if (tier >= 4320) return '8K'
  if (tier >= 2160) return '4K'
  return `${tier}p`
}

export function qualityLabel(item: Pick<DownloadRecord, 'kind' | 'quality' | 'width' | 'height'>): string {
  if (item.kind === 'audio' || isAudioQuality(item.quality)) return item.quality === 'audio-mp3' ? 'MP3' : 'M4A'
  const label = resolutionLabel(item.width, item.height)
  if (label) return label
  return item.quality === 'best' ? '' : `${item.quality}p`
}

// =============================================================================
// 本地播放：续播与页面地址（download 11.3）
// =============================================================================

/** 保存的进度在 10s 到结束前 10s 之间才续播；地址带 t 参数时（窗口模式切换、主题切换后重新加载）以 t 为准 */
export function resumePosition(saved: number | undefined, durationSec: number, t?: number): number {
  if (t !== undefined && Number.isFinite(t) && t >= 0) return durationSec > 0 ? Math.min(t, durationSec) : t
  if (!saved || !Number.isFinite(saved) || saved < 10) return 0
  if (durationSec > 0 && saved > durationSec - 10) return 0
  return saved
}

/** 播放到 95% 以上记为看完，下次从头播放 */
export function isWatched(positionSec: number, durationSec: number) {
  return durationSec > 0 && positionSec >= durationSec * 0.95
}

export const LOCAL_PLAYER_PAGE = 'local-player.html'

/** 本地播放页的查询参数（主进程拼到 file:// 地址后面） */
export function localPlayerQuery(id: string, t?: number): Record<string, string> {
  const q: Record<string, string> = { id }
  if (t && t > 0) q.t = `${Math.floor(t)}s`
  return q
}

/** "12s" / "12" → 12；非法值为 undefined */
export function parseStartTime(v: string | null | undefined): number | undefined {
  if (!v) return undefined
  const m = /^(\d+)s?$/.exec(v.trim())
  return m ? Number(m[1]) : undefined
}

/** 解析本地播放页地址：file: 协议、文件名为 local-player.html、id 合法 */
export function parseLocalPlayerUrl(url: string): { id: string; t?: number } | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'file:' || !u.pathname.endsWith(`/${LOCAL_PLAYER_PAGE}`)) return null
  const id = u.searchParams.get('id')
  if (!isRecordId(id)) return null
  return { id, t: parseStartTime(u.searchParams.get('t')) }
}

// =============================================================================
// 下载记录的校验与清理（download 8）
// =============================================================================

export const DOWNLOADS_FILE_VERSION = 1
/** 失败、已取消的记录最多保留的条数 */
export const MAX_FAILED_RECORDS = 50

const STATES: readonly DownloadState[] = ['queued', 'running', 'paused', 'done', 'failed', 'canceled']
const pos = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

/**
 * 逐条校验，非法的记录返回 null。进行中、排队中的记录读出来改成已暂停：客户端上次退出（或崩溃）时还没下完，
 * 启动后不自动继续（download 5.3）
 */
export function normalizeRecord(raw: unknown): DownloadRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isRecordId(r.id) || !isVideoId(r.videoId) || !isDownloadQuality(r.quality)) return null
  if (typeof r.state !== 'string' || !STATES.includes(r.state as DownloadState)) return null
  const createdAt = pos(r.createdAt)
  if (createdAt === undefined) return null
  let state = r.state as DownloadState
  if (state === 'running' || state === 'queued') state = 'paused'
  const rec: DownloadRecord = {
    id: r.id,
    videoId: r.videoId,
    title: typeof r.title === 'string' ? r.title.slice(0, 500) : '',
    channel: typeof r.channel === 'string' ? r.channel.slice(0, 200) : '',
    durationSec: pos(r.durationSec) ?? 0,
    quality: r.quality,
    state,
    tag: typeof r.tag === 'number' && Number.isInteger(r.tag) && r.tag >= 1 && r.tag < 1000 ? r.tag : 1,
    kind: qualityKind(r.quality),
    createdAt,
  }
  if (typeof r.error === 'string' && (DOWNLOAD_ERROR_CODES as readonly string[]).includes(r.error)) rec.error = r.error as DownloadErrorCode
  if (typeof r.errorDetail === 'string') rec.errorDetail = r.errorDetail.slice(0, 300)
  if (typeof r.filePath === 'string' && r.filePath) rec.filePath = r.filePath
  if (typeof r.dir === 'string' && r.dir) rec.dir = r.dir
  for (const k of ['bytesTotal', 'fileSize', 'width', 'height', 'finishedAt', 'positionSec', 'lastPlayedAt'] as const) {
    const v = pos(r[k])
    if (v !== undefined) rec[k] = v
  }
  if (r.watched === true) rec.watched = true
  // 已完成但没有文件路径的记录没有意义
  if (state === 'done' && !rec.filePath) return null
  return rec
}

/** 读取 downloads.json 的内容：逐条校验，返回合法记录和丢掉的条数 */
export function parseDownloadsFile(raw: unknown): { records: DownloadRecord[]; dropped: number } {
  const list = (raw as { records?: unknown } | null)?.records
  if (!Array.isArray(list)) return { records: [], dropped: raw === undefined || raw === null ? 0 : 1 }
  const records: DownloadRecord[] = []
  const seen = new Set<string>()
  let dropped = 0
  for (const item of list) {
    const rec = normalizeRecord(item)
    if (!rec || seen.has(rec.id)) {
      dropped++
      continue
    }
    seen.add(rec.id)
    records.push(rec)
  }
  return { records: pruneRecords(records), dropped }
}

/** 新的在前；失败、已取消的记录最多保留 50 条，超出时丢掉最旧的 */
export function pruneRecords(records: readonly DownloadRecord[]): DownloadRecord[] {
  const sorted = [...records].sort((a, b) => b.createdAt - a.createdAt)
  let failed = 0
  return sorted.filter((r) => {
    if (r.state !== 'failed' && r.state !== 'canceled') return true
    failed++
    return failed <= MAX_FAILED_RECORDS
  })
}

/** 记录 → 推给页面的任务（去掉文件路径） */
export function toTask(r: DownloadRecord, extra: Partial<DownloadTask> = {}): DownloadTask {
  const { filePath: _filePath, dir: _dir, tag: _tag, ...rest } = r
  return { ...rest, ...extra }
}

// =============================================================================
// 管理页、本地播放页的接口类型（download 12）
// =============================================================================

/** download:storage：保存位置和磁盘空间 */
export interface DownloadStorage {
  /** 保存目录（显示用；macOS / Linux 的家目录写成 ~） */
  dirLabel: string
  /** 保存目录所在磁盘的剩余空间，读不到时为空 */
  freeBytes?: number
  /** 已下载、文件还在的视频的总大小 */
  usedBytes: number
  /** 已下载、文件还在的条数 */
  count: number
  /** 默认画质（设置里的 download.quality）：播放页拿不到 settings:get，画质弹层从这里读 */
  defaultQuality: DownloadQuality
  /** 保存位置是不是默认目录（系统下载目录下的 youtube-desktop）；不是时设置里显示"恢复默认" */
  isDefaultDir: boolean
}

export type DownloadStartResult =
  | { ok: true; id: string; existing?: boolean }
  | { ok: false; error: DownloadErrorCode | 'invalid' | 'low-space'; freeBytes?: number; needBytes?: number }

/** delete：取消下载（结束进程、删中间文件）并从列表里移除，播放页弹层"下载中"的删除按钮 */
export type DownloadControlAction = 'pause' | 'resume' | 'cancel' | 'retry' | 'remove' | 'delete'

/** local:open 的结果：不含文件路径（download 12） */
export type LocalOpenResult =
  | {
      ok: true
      id: string
      videoId: string
      title: string
      channel: string
      durationSec: number
      kind: DownloadKind
      quality: DownloadQuality
      width?: number
      height?: number
      fileSize?: number
      finishedAt?: number
      /** 保存的播放进度（秒） */
      positionSec: number
      /** 封面（data URL），没有缩略图时为空 */
      cover?: string
      /** 播放页当前主题 */
      theme: 'dark' | 'light'
      /** ytdc-media://play/<令牌> */
      src: string
    }
  | { ok: false; error: 'not-found' | 'missing'; title?: string }

export type LocalAction = 'online' | 'reveal' | 'open-file' | 'remove'

/** 打开管理页的入口（统计 open_downloads_page 的 entry，download 14） */
export type DownloadsPageEntry = 'bubble' | 'player' | 'offline' | 'settings' | 'shortcut' | 'notification'

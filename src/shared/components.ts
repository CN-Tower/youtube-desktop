/**
 * 下载组件（yt-dlp、FFmpeg）的来源和组件状态（docs/components.md，specs/2026-12-17-download-videos.md 第 6 节）。
 *
 * 客户端直接从上游下载，不经过我们自己的服务器，也不校验签名（2026-12-17 决定）：
 * - yt-dlp：GitHub Release（yt-dlp/yt-dlp），onedir 包；
 * - FFmpeg：macOS、Linux 用 ffmpeg.martin-riedl.de 的正式版（macOS 的已签名并公证），ffmpeg、ffprobe 各一个 zip；
 *   Windows 用 GitHub Release（yt-dlp/FFmpeg-Builds，yt-dlp 推荐的构建），从整包里取出 ffmpeg.exe、ffprobe.exe。
 * 完整性只靠 HTTPS 和上游在同一处发布的 SHA-256 校验文件：能发现下载不完整、被中间环节改坏，防不住上游本身被入侵。
 *
 * 这里只放纯计算（来源表、地址解析、校验文件解析），主进程、页面和单元测试共用；下载和安装在 src/main/download/components.ts。
 */

export const COMPONENT_NAMES = ['yt-dlp', 'ffmpeg'] as const
export type ComponentName = (typeof COMPONENT_NAMES)[number]

const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** 版本号也用作目录名：只允许字母、数字和 . _ -，不能以点开头 */
export function isComponentVersion(v: unknown): v is string {
  return typeof v === 'string' && VERSION_RE.test(v)
}

/** 版本目录里的相对路径（.entry 文件）：不能是绝对路径、不能带 ..、反斜杠、盘符 */
export function isSafeEntry(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 260) return false
  if (v.startsWith('/') || v.includes('\\') || /^[A-Za-z]:/.test(v)) return false
  return v.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..')
}

// =============================================================================
// yt-dlp：GitHub Release
// =============================================================================

export const YTDLP_REPO = 'https://github.com/yt-dlp/yt-dlp'
/** 重定向到 /releases/tag/<版本>，从这里拿到最新版本号，不调用 GitHub API（未登录时每个 IP 每小时 60 次，共用代理出口时容易超） */
export const YTDLP_LATEST = `${YTDLP_REPO}/releases/latest`
export const YTDLP_CHECKSUMS = 'SHA2-256SUMS'

export interface YtdlpAsset {
  /** release 里的 onedir 包 */
  asset: string
  /** 包里可执行文件的路径（2026.12.12 实测） */
  entry: string
}

/** 各平台的 onedir 包；macOS 是 universal 包，arm64 和 x64 共用 */
export function ytdlpAsset(platform: string, arch: string): YtdlpAsset | null {
  const table: Record<string, YtdlpAsset> = {
    'darwin-arm64': { asset: 'yt-dlp_macos.zip', entry: 'yt-dlp_macos' },
    'darwin-x64': { asset: 'yt-dlp_macos.zip', entry: 'yt-dlp_macos' },
    'win32-x64': { asset: 'yt-dlp_win.zip', entry: 'yt-dlp.exe' },
    'win32-arm64': { asset: 'yt-dlp_win_arm64.zip', entry: 'yt-dlp_arm64.exe' },
    'linux-x64': { asset: 'yt-dlp_linux.zip', entry: 'yt-dlp_linux' },
    'linux-arm64': { asset: 'yt-dlp_linux_aarch64.zip', entry: 'yt-dlp_linux_aarch64' },
  }
  return table[`${platform}-${arch}`] ?? null
}

/** releases/latest 的重定向目标 → 版本号。只接受 github.com 上这个仓库的 tag 地址，版本号要能当目录名 */
export function parseYtdlpTag(location: string): string | null {
  let u: URL
  try {
    u = new URL(location, YTDLP_REPO)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') return null
  const m = /^\/yt-dlp\/yt-dlp\/releases\/tag\/([^/]+)$/.exec(u.pathname)
  if (!m) return null
  let tag: string
  try {
    tag = decodeURIComponent(m[1])
  } catch {
    return null
  }
  return isComponentVersion(tag) ? tag : null
}

export function ytdlpFileUrl(tag: string, name: string) {
  return `${YTDLP_REPO}/releases/download/${encodeURIComponent(tag)}/${name}`
}

// =============================================================================
// FFmpeg：ffmpeg.martin-riedl.de（macOS、Linux）、yt-dlp/FFmpeg-Builds（Windows）
// =============================================================================

export const MARTIN_RIEDL = 'https://ffmpeg.martin-riedl.de'
export const FFMPEG_BUILDS = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest'
export const FFMPEG_BUILDS_RELEASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/tag/latest'
export const FFMPEG_BUILDS_CHECKSUMS = 'checksums.sha256'

export type FfmpegBinary = 'ffmpeg' | 'ffprobe'

export type FfmpegSource =
  /** ffmpeg、ffprobe 各一个 zip，zip 里只有这一个可执行文件；每个 zip 旁边有 <文件>.sha256 */
  | { kind: 'martin-riedl'; os: 'macos' | 'linux'; arch: 'arm64' | 'amd64' }
  /** 一个整包（含 ffplay、文档），可执行文件在 <dir>/bin/ 下；release 里有 checksums.sha256。每天重新构建，文件名不变 */
  | { kind: 'ffmpeg-builds'; asset: string; dir: string }

export function ffmpegSource(platform: string, arch: string): FfmpegSource | null {
  const cpu = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'amd64' : null
  if (!cpu) return null
  if (platform === 'darwin') return { kind: 'martin-riedl', os: 'macos', arch: cpu }
  if (platform === 'linux') return { kind: 'martin-riedl', os: 'linux', arch: cpu }
  if (platform === 'win32') {
    const dir = cpu === 'arm64' ? 'ffmpeg-master-latest-winarm64-gpl' : 'ffmpeg-master-latest-win64-gpl'
    return { kind: 'ffmpeg-builds', asset: `${dir}.zip`, dir }
  }
  return null
}

/** martin-riedl 的"最新正式版"固定地址，重定向到具体的构建目录 */
export function martinRiedlLatest(src: Extract<FfmpegSource, { kind: 'martin-riedl' }>, binary: FfmpegBinary) {
  return `${MARTIN_RIEDL}/redirect/latest/${src.os}/${src.arch}/release/${binary}.zip`
}

/**
 * 重定向目标 /download/<os>/<arch>/<构建编号>_<版本>/<文件>.zip → 具体地址和 FFmpeg 版本号。
 * 只接受同一个站点、同一个平台的下载目录，版本号要能当目录名
 */
export function parseMartinRiedlLocation(
  location: string,
  src: Extract<FfmpegSource, { kind: 'martin-riedl' }>,
  binary: FfmpegBinary,
): { url: string; version: string } | null {
  let u: URL
  try {
    u = new URL(location, MARTIN_RIEDL)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.hostname !== new URL(MARTIN_RIEDL).hostname || u.search || u.hash) return null
  const m = new RegExp(`^/download/${src.os}/${src.arch}/(\\d+)_([^/]+)/${binary}\\.zip$`).exec(u.pathname)
  if (!m || !isComponentVersion(m[2])) return null
  return { url: u.href, version: m[2] }
}

/** FFmpeg-Builds 整包里要取出的文件：zip 内路径 → 安装后的文件名 */
export function ffmpegBuildsEntries(src: Extract<FfmpegSource, { kind: 'ffmpeg-builds' }>): Record<string, string> {
  return {
    [`${src.dir}/bin/ffmpeg.exe`]: 'ffmpeg.exe',
    [`${src.dir}/bin/ffprobe.exe`]: 'ffprobe.exe',
    [`${src.dir}/LICENSE.txt`]: 'LICENSE.txt',
  }
}

/**
 * `ffmpeg -version` 第一行里的版本：正式版是 "9.1"，FFmpeg-Builds 的开发版是 "N-122345-g1a2b3c4d5e-20261216"。
 * 用作版本目录名和界面上显示的版本，不能当目录名时返回 null
 */
export function ffmpegVersionLabel(output: string): string | null {
  const m = /^ffmpeg version (\S+)/m.exec(output)
  return m && isComponentVersion(m[1]) ? m[1] : null
}

/**
 * 手动下载入口：上游发布页（在浏览器里打开，自己选文件下载）和需要下载的文件名。
 * 不依赖解析版本，网络不好、解析下载计划失败时设置里也能显示（download 9.3）。
 */
export interface ComponentDownloadHint {
  name: ComponentName
  /** 上游发布页 */
  page: string
  /** 需要下载的文件名；macOS、Linux 的 FFmpeg 要两个 */
  files: string[]
}

export function componentDownloadHints(platform: string, arch: string): ComponentDownloadHint[] {
  const out: ComponentDownloadHint[] = []
  const ytdlp = ytdlpAsset(platform, arch)
  if (ytdlp) out.push({ name: 'yt-dlp', page: `${YTDLP_REPO}/releases/latest`, files: [ytdlp.asset] })
  const ffmpeg = ffmpegSource(platform, arch)
  if (ffmpeg?.kind === 'martin-riedl') {
    out.push({ name: 'ffmpeg', page: `${MARTIN_RIEDL}/`, files: ['ffmpeg.zip', 'ffprobe.zip'] })
  } else if (ffmpeg?.kind === 'ffmpeg-builds') {
    out.push({ name: 'ffmpeg', page: FFMPEG_BUILDS_RELEASE, files: [ffmpeg.asset] })
  }
  return out
}

// =============================================================================
// 校验文件
// =============================================================================

/**
 * sha256sum 格式的校验文件（yt-dlp 的 SHA2-256SUMS、FFmpeg-Builds 的 checksums.sha256、martin-riedl 的 <文件>.sha256）：
 * 每行 "<64 位十六进制>  <文件名>"，文件名前可能有 *（二进制模式）。返回 文件名 → 小写哈希
 */
export function parseChecksums(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Fa-f0-9]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (m) out.set(m[2], m[1].toLowerCase())
  }
  return out
}

// =============================================================================
// 本地状态
// =============================================================================

/** userData/components/current.json：当前使用的版本和上一个版本（回退时保留） */
export interface CurrentVersions {
  'yt-dlp'?: string
  ffmpeg?: string
  previous?: { 'yt-dlp'?: string; ffmpeg?: string }
}

export function parseCurrent(raw: unknown): CurrentVersions {
  const out: CurrentVersions = {}
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  for (const name of COMPONENT_NAMES) if (isComponentVersion(r[name])) out[name] = r[name] as string
  const prev = r.previous as Record<string, unknown> | undefined
  if (prev && typeof prev === 'object') {
    out.previous = {}
    for (const name of COMPONENT_NAMES) if (isComponentVersion(prev[name])) out.previous[name] = prev[name] as string
  }
  return out
}

/**
 * 推给页面的组件状态（download:components / download:components-state）。
 * - missing：没有安装；installing：首次安装中；ready：可以下载；
 * - unsupported：当前平台没有可用的上游构建；
 * - error：没有安装，并且最近一次安装失败（离线、上游访问不了、校验不通过）
 */
export type ComponentsStatus = 'missing' | 'installing' | 'ready' | 'unsupported' | 'error'
/** network：上游访问不了；verify：SHA-256 和上游校验文件对不上；download：下载或解压失败；selftest：装好后运行不了 */
export type ComponentsError = 'network' | 'verify' | 'download' | 'selftest'

/**
 * 最近一次安装 / 更新失败的具体原因，设置和画质弹层直接显示给用户（download 6.4）。
 * detail 是技术描述（HTTP 状态、超时、字节数等），不含 Cookie、完整请求头或带查询参数的地址。
 */
export interface ComponentsFailure {
  kind: ComponentsError
  /** 出错的组件 */
  component?: ComponentName
  /** 出错的上游文件名（zip） */
  file?: string
  /** 具体原因，例如 "connection closed after 123 of 456 bytes"、"HTTP 403 (github.com)" */
  detail: string
  /** 已经下载并保留下来的字节数；大于 0 时重试会从断点继续 */
  downloaded?: number
  /** 文件总字节数（已知时） */
  size?: number
  /** 自动重试后仍失败时一共尝试了几次 */
  attempts?: number
  /** 失败时间（毫秒） */
  at: number
}

/** 设置"下载 → 组件"里每个组件的详情 */
export interface ComponentDetail {
  version?: string
  /** 安装目录（显示用，macOS / Linux 的家目录写成 ~）；没装时为空 */
  path?: string
  /** 下载地址：已安装的是当时下载的文件，没装的是这次会下载的文件（解析过来源之后才有） */
  urls: string[]
}

export interface ComponentsState {
  status: ComponentsStatus
  /** 首次安装要下载的总字节（向上游查询各文件的体积），还没查到时为空 */
  downloadSize?: number
  /** 安装进度 0~1（首次安装和后台更新都推送） */
  progress?: number
  /** 已安装时后台检查 / 更新中 */
  updating?: boolean
  /** 已安装的版本 */
  versions: Partial<Record<ComponentName, string>>
  /** 上次检查更新的时间（毫秒） */
  lastCheck?: number
  /** 最近一次安装 / 更新失败的原因 */
  error?: ComponentsError
  /** 最近一次安装 / 更新失败的具体原因（error 为它的类别） */
  failure?: ComponentsFailure
  /** 每个组件的安装目录和下载地址 */
  details: Partial<Record<ComponentName, ComponentDetail>>
  /** 手动下载入口：上游发布页和文件名，不依赖下载计划能否解析成功 */
  manual?: ComponentDownloadHint[]
}

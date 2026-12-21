import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { app, dialog, net, shell, type BrowserWindow } from 'electron'
import {
  COMPONENT_NAMES,
  componentDownloadHints,
  ffmpegBuildsEntries,
  ffmpegSource,
  ffmpegVersionLabel,
  FFMPEG_BUILDS,
  FFMPEG_BUILDS_CHECKSUMS,
  isSafeEntry,
  martinRiedlLatest,
  parseChecksums,
  parseCurrent,
  parseMartinRiedlLocation,
  parseYtdlpTag,
  ytdlpAsset,
  ytdlpFileUrl,
  YTDLP_CHECKSUMS,
  YTDLP_LATEST,
  type ComponentDetail,
  type ComponentDownloadHint,
  type ComponentName,
  type ComponentsError,
  type ComponentsFailure,
  type ComponentsState,
  type CurrentVersions,
  type FfmpegBinary,
} from '../../shared/components'
import { translate } from '../../shared/i18n'
import { track } from '../analytics'
import { log } from '../log'
import { openExternal } from '../nav-guard'
import { youtubeSession } from '../session'
import { settings } from '../settings'
import { extractEntries, extractZip } from '../update/archive'
import { ProcessRun } from './runner'
import { describeError, downloadResumable, sha256File, TransferError } from './transfer'

/**
 * 下载组件（docs/components.md，specs/2026-12-17-download-videos.md 第 6 节，下文"download x.y"）：yt-dlp（onedir 包）和 FFmpeg（ffmpeg + ffprobe）。
 * 首次使用时下载，不打进安装包。直接从上游下载（yt-dlp 和 Windows 的 FFmpeg 来自 GitHub Release，macOS、Linux 的 FFmpeg
 * 来自 ffmpeg.martin-riedl.de），不经过我们自己的服务器，也不校验签名；每个文件按上游同一处发布的 SHA-256 校验，先校验后解压。
 * 来源表和地址解析在 src/shared/components.ts。
 *
 * 版本：yt-dlp 跟随 GitHub 的最新正式版（releases/latest），装过组件后启动 30s、每 6 小时、任务因 extractor / http-403
 * 失败后检查一次，有新版本就装到新的版本目录；不用 yt-dlp 自己的 -U。FFmpeg 只在首次安装和"重新安装"时下载，不自动更新
 * （合并和转封装对 FFmpeg 版本不敏感，Windows 的整包约 206 MB）。
 *
 * userData/components/
 *   current.json          当前使用的版本和上一个版本
 *   yt-dlp/<版本>/…       onedir 解压结果，.entry 记可执行文件的相对路径
 *   ffmpeg/<版本>/ffmpeg、ffprobe
 *   cache/                yt-dlp 的 --cache-dir
 *   .tmp/                 下载中的文件，启动时清空
 * 所有请求走 youtube 分区，跟随客户端的代理设置（download 6.4）。日志前缀 [component]。
 */

const FIRST_CHECK_DELAY = 30_000
const CHECK_INTERVAL = 6 * 60 * 60 * 1000
/** 任务因 extractor / http-403 失败后检查更新：10 分钟内只检查一次 */
const FAILURE_CHECK_GAP = 10 * 60_000
const REQUEST_TIMEOUT = 20_000
/** 下载文件时连续多久没有收到字节就中断并续传（不是整个下载的总时长：慢速网络下载 206 MB 也能下完） */
const DOWNLOAD_IDLE_TIMEOUT = 60_000
/** 每个文件自动尝试的总次数（含第一次）。失败时保留 .part，最后一次仍然失败才报错 */
const DOWNLOAD_ATTEMPTS = 4
const DOWNLOAD_RETRY_BASE_DELAY = 1000
const SELFTEST_TIMEOUT = 30_000
/** 单个文件的体积上限，防止异常的响应把磁盘写满（最大的是 Windows x64 的 FFmpeg 整包，2026-12 约 206 MB） */
const MAX_FILE_SIZE = 600 * 1024 * 1024
/** 解析好的下载计划（版本、地址、哈希、体积）在这段时间内复用：弹层打开时先解析一次显示体积，点"下载组件"时不用再查 */
const PLAN_TTL = 10 * 60_000
/** 没下完的 .part（按 sha256 命名）保留多久：支持退出、崩溃后重开继续下载，过期在启动时清掉 */
const PART_TTL = 7 * 24 * 60 * 60 * 1000

const root = () => join(app.getPath('userData'), 'components')
const currentFile = () => join(root(), 'current.json')
const tmpDir = () => join(root(), '.tmp')
export const componentsCacheDir = () => join(root(), 'cache')
const versionDir = (name: ComponentName, version: string) => join(root(), name, version)
/** 版本目录里记下当时的下载地址，设置里显示（2026-12-18） */
const SOURCE_FILE = '.source.json'
/** 可续传的临时文件：同一个期望哈希的多次尝试共用一个文件 */
const partFile = (sha256: string) => join(tmpDir(), `${sha256}.part`)
const partNameRe = /^[0-9a-f]{64}\.part$/

const lang = () => settings().get().language
const tr = (key: Parameters<typeof translate>[1]) => translate(lang(), key)

/**
 * Windows 上刚运行过的 exe、杀毒软件的实时扫描会短暂占用目录里的文件：这时 rename / rm 目录会报 EPERM、EACCES
 * 或 EBUSY，稍等就恢复（2026-12-18 在 Windows 实测：FFmpeg 解压、自检通过后 rename 报 EPERM，再次安装仍复现）。
 * 重试有限次，还不行就把错误抛给调用方显示原因。其它平台和其它错误直接抛。
 */
const WIN_FS_RETRY_DELAYS = [50, 100, 200, 400, 800, 1500, 2000, 3000, 3000]
async function retryWindowsFs<T>(what: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      const transient = code === 'EPERM' || code === 'EACCES' || code === 'EBUSY'
      if (process.platform !== 'win32' || !transient || attempt >= WIN_FS_RETRY_DELAYS.length) throw e
      const delay = WIN_FS_RETRY_DELAYS[attempt]
      log.warn(`[component] ${what} failed (${code}), retry in ${delay}ms`)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}

/** 显示用的路径：macOS / Linux 上家目录写成 ~ */
function displayPath(p: string) {
  const home = homedir()
  if (process.platform === 'win32' || !home) return p
  return p === home || p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p
}

export interface ComponentPaths {
  ytdlp: string
  ffmpegDir: string
  versions: Record<ComponentName, string>
}

interface RemoteFile {
  url: string
  /** 上游校验文件里的 SHA-256（小写） */
  sha256: string
  /** HEAD 拿到的体积，用于显示首次下载的总量和安装进度；拿不到时为空 */
  size?: number
}

interface ComponentPlan {
  name: ComponentName
  /** 安装前就知道的版本（yt-dlp 的 tag、martin-riedl 的版本）；FFmpeg-Builds 没有版本号，装好后按 ffmpeg -version 取 */
  version?: string
  files: RemoteFile[]
}

class InstallError extends Error {
  /** 失败发生在哪个组件 / 文件、已经保留了多少字节：state().failure 显示给用户 */
  component?: ComponentName
  file?: string
  downloaded?: number
  size?: number
  attempts?: number

  constructor(
    readonly kind: ComponentsError,
    message: string,
  ) {
    super(message)
  }
}

/** 先写临时文件再改名，读到的不会是写了一半的内容 */
async function writeAtomic(file: string, data: string) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(`${file}.tmp`, data)
  await rename(`${file}.tmp`, file)
}

/** 一次性的元数据请求（版本、校验文件）：短暂网络错误也自动重试 2 次 */
async function retryRequest<T>(url: string, fn: () => Promise<T>): Promise<T> {
  let last: unknown
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fn()
    } catch (e) {
      const err = e instanceof InstallError ? e : new InstallError('network', describeError(e))
      last = err
      if (err.kind !== 'network' || attempt === 3) throw err
      log.warn(`[component] request ${new URL(url).host} failed (${err.message}); retry ${attempt}/2`)
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
    }
  }
  throw last
}

/**
 * 重定向的目标地址，不跟随。yt-dlp 的 releases/latest、martin-riedl 的 redirect/latest 都靠它拿到具体版本。
 * session.fetch 不支持 redirect: 'manual'（直接报错），也拿不到跳转后的地址，所以用 net.request 的 redirect 事件
 */
function redirectTarget(url: string): Promise<string> {
  return retryRequest(url, () => redirectTargetOnce(url))
}

function redirectTargetOnce(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = net.request({ url, session: youtubeSession(), redirect: 'manual', method: 'GET' })
    const timer = setTimeout(() => {
      req.abort()
      reject(new InstallError('network', `timeout ${new URL(url).host}`))
    }, REQUEST_TIMEOUT)
    const done = () => clearTimeout(timer)
    req.on('redirect', (_status, _method, location) => {
      done()
      resolve(location)
      req.abort()
    })
    req.on('response', (res) => {
      done()
      reject(new InstallError('network', `HTTP ${res.statusCode} without redirect (${new URL(url).host})`))
      req.abort()
    })
    req.on('error', (e) => {
      done()
      reject(new InstallError('network', describeError(e)))
    })
    req.end()
  })
}

async function fetchText(url: string): Promise<string> {
  return retryRequest(url, async () => {
    let res: Response
    try {
      res = await youtubeSession().fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT), cache: 'no-store' })
    } catch (e) {
      throw new InstallError('network', `request failed: ${describeError(e)}`)
    }
    if (!res.ok) throw new InstallError('network', `HTTP ${res.status} (${new URL(url).host})`)
    try {
      return await res.text()
    } catch (e) {
      throw new InstallError('network', `response interrupted: ${describeError(e)}`)
    }
  })
}

/** 文件体积（HEAD，跟随重定向），拿不到时为空，不影响安装 */
async function remoteSize(url: string): Promise<number | undefined> {
  try {
    const res = await youtubeSession().fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(REQUEST_TIMEOUT), cache: 'no-store' })
    const n = Number(res.headers.get('content-length'))
    return res.ok && Number.isFinite(n) && n > 0 ? n : undefined
  } catch {
    return undefined
  }
}

/** 校验文件里某个文件的哈希，找不到时按校验失败处理 */
function checksumOf(text: string, name: string): string {
  const sha = parseChecksums(text).get(name)
  if (!sha) throw new InstallError('verify', `no checksum for ${name}`)
  return sha
}

function urlFileName(url: string): string {
  return basename(new URL(url).pathname) || 'download'
}

/** 自检：yt-dlp --version、ffmpeg -version、ffprobe -version，30s 超时。返回输出的第一行 */
async function selfTest(exe: string, args: string[]): Promise<string> {
  const run = new ProcessRun(exe, args, { collectStdout: true, timeout: SELFTEST_TIMEOUT })
  const r = await run.done
  const out = run.stdoutText().trim()
  if (r.spawnError || r.code !== 0 || !out) {
    throw new InstallError('selftest', `${r.spawnError ?? `exit ${r.code}`} ${r.stderrTail.slice(-2).join(' | ').slice(0, 200)}`)
  }
  return out.split('\n')[0].slice(0, 120)
}

export class ComponentManager {
  private current: CurrentVersions = {}
  /** 已安装的可执行文件 */
  private entries: Partial<Record<ComponentName, string>> = {}
  /** 已安装版本的下载地址（版本目录里的 .source.json） */
  private sources: Partial<Record<ComponentName, string[]>> = {}
  private task: Promise<boolean> | null = null
  /** 这次安装的进度 0~1 */
  private progress: number | undefined
  private lastCheck: number | undefined
  /** 最近一次失败（成功装好后清掉），state().failure 的来源 */
  private failure: ComponentsFailure | undefined
  private readonly manual: ComponentDownloadHint[] = componentDownloadHints(process.platform, process.arch)
  private plans = new Map<ComponentName, { at: number; plan: ComponentPlan }>()
  private prefetching: Promise<void> | null = null
  private lastFailureCheck = 0
  private timers: NodeJS.Timeout[] = []
  private readonly ytdlp = ytdlpAsset(process.platform, process.arch)
  private readonly ffmpeg = ffmpegSource(process.platform, process.arch)

  constructor(private readonly notify: (s: ComponentsState) => void) {}

  /** 启动时读当前版本，清理过期的下载残留和不再使用的旧版本；装过组件的才定时检查更新（download 6.4） */
  async init() {
    await this.cleanupOldParts()
    try {
      this.current = parseCurrent(JSON.parse(await readFile(currentFile(), 'utf8')))
    } catch {
      this.current = {}
    }
    await this.checkInstalled()
    if (this.installed()) {
      log.info(`[component] installed yt-dlp ${this.current['yt-dlp']}, ffmpeg ${this.current.ffmpeg}`)
      await this.cleanupOldVersions()
      this.schedule()
    }
  }

  dispose() {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  private schedule() {
    if (this.timers.length) return
    this.timers.push(setTimeout(() => void this.check('startup'), FIRST_CHECK_DELAY))
    this.timers.push(setInterval(() => void this.check('interval'), CHECK_INTERVAL))
  }

  private supported() {
    return !!this.ytdlp && !!this.ffmpeg
  }

  private installed() {
    return COMPONENT_NAMES.every((n) => !!this.entries[n])
  }

  /** 按 current.json 和版本目录里的 .entry 找可执行文件，文件不在的算没装；顺便读下载地址 */
  private async checkInstalled() {
    for (const name of COMPONENT_NAMES) {
      delete this.entries[name]
      delete this.sources[name]
      const v = this.current[name]
      if (!v) continue
      try {
        const entry = (await readFile(join(versionDir(name, v), '.entry'), 'utf8')).trim()
        if (!isSafeEntry(entry)) continue
        const exe = join(versionDir(name, v), ...entry.split('/'))
        if (existsSync(exe)) this.entries[name] = exe
      } catch {
        // 没有 .entry：没装完或者被删了
      }
      if (this.entries[name]) this.sources[name] = await this.readSource(name, v)
    }
  }

  /**
   * 版本目录里记下的下载地址。没有记录的（2026-12-18 之前装的）按版本推出来：yt-dlp 和 FFmpeg-Builds 能推出，
   * martin-riedl 的地址里有构建编号，推不出来就不显示
   */
  private async readSource(name: ComponentName, version: string): Promise<string[]> {
    try {
      const raw = JSON.parse(await readFile(join(versionDir(name, version), SOURCE_FILE), 'utf8')) as { urls?: unknown }
      if (Array.isArray(raw.urls)) return raw.urls.filter((u): u is string => typeof u === 'string' && u.startsWith('https://')).slice(0, 4)
    } catch {
      // 没有记录
    }
    if (name === 'yt-dlp' && this.ytdlp) return [ytdlpFileUrl(version, this.ytdlp.asset)]
    if (name === 'ffmpeg' && this.ffmpeg?.kind === 'ffmpeg-builds') return [`${FFMPEG_BUILDS}/${this.ffmpeg.asset}`]
    return []
  }

  /** 设置里点安装目录：在系统文件管理器里打开（目录在主进程里决定，页面只传组件名） */
  async openDir(name: ComponentName) {
    const v = this.current[name]
    if (!v || !this.entries[name]) return
    const error = await shell.openPath(versionDir(name, v))
    if (error) log.warn(`[component] open ${name} dir failed: ${error}`)
  }

  /** 设置里点"打开发布页"：手动下载用系统默认浏览器（内置浏览器不一定能下载文件），地址由来源表生成 */
  openManualPage(name: ComponentName) {
    const hint = this.manual.find((h) => h.name === name)
    if (hint) openExternal(hint.page)
  }

  /** 每个组件的安装目录和下载地址 */
  private details(): Partial<Record<ComponentName, ComponentDetail>> {
    const out: Partial<Record<ComponentName, ComponentDetail>> = {}
    for (const name of COMPONENT_NAMES) {
      const v = this.current[name]
      if (this.entries[name] && v) {
        out[name] = { version: v, path: displayPath(versionDir(name, v)), urls: this.sources[name] ?? [] }
        continue
      }
      const plan = this.plans.get(name)?.plan
      if (plan) out[name] = { version: plan.version, urls: plan.files.map((f) => f.url) }
    }
    return out
  }

  /** 可以启动下载的组件路径；没装好时为 null */
  paths(): ComponentPaths | null {
    const ytdlp = this.entries['yt-dlp']
    const ffmpeg = this.entries.ffmpeg
    if (!ytdlp || !ffmpeg) return null
    return { ytdlp, ffmpegDir: dirname(ffmpeg), versions: { 'yt-dlp': this.current['yt-dlp']!, ffmpeg: this.current.ffmpeg! } }
  }

  state(): ComponentsState {
    const versions: ComponentsState['versions'] = {}
    for (const name of COMPONENT_NAMES) if (this.entries[name]) versions[name] = this.current[name]
    // 正在安装 / 更新时不显示上一次的失败，装完（或再次失败）由 finally 的 push 刷新
    const failure = this.task ? undefined : this.failure
    const base = { versions, lastCheck: this.lastCheck, error: failure?.kind, failure, details: this.details(), manual: this.manual }
    if (this.installed()) return { ...base, status: 'ready', updating: !!this.task, progress: this.task ? this.progress : undefined }
    if (this.task) return { ...base, status: 'installing', progress: this.progress, downloadSize: this.downloadSize() }
    if (!this.supported()) return { ...base, status: 'unsupported' }
    if (failure) return { ...base, status: 'error', downloadSize: this.downloadSize() }
    return { ...base, status: 'missing', downloadSize: this.downloadSize() }
  }

  /** 首次安装要下载的总量：没装的组件的文件体积之和；有文件体积未知时为空 */
  private downloadSize() {
    let sum = 0
    for (const name of COMPONENT_NAMES) {
      if (this.entries[name]) continue
      const plan = this.plans.get(name)?.plan
      if (!plan) return undefined
      for (const f of plan.files) {
        if (!f.size) return undefined
        sum += f.size
      }
    }
    return sum || undefined
  }

  private push() {
    this.notify(this.state())
  }

  /** 画质弹层打开、还没安装时先解析下载计划，显示首次要下载的总量。用户打开弹层才会请求 */
  prefetch() {
    if (this.installed() || this.task || this.prefetching || !this.supported()) return
    const missing = COMPONENT_NAMES.filter((n) => !this.entries[n])
    this.prefetching = this.resolve(missing)
      .then(() => undefined)
      .catch((e: Error) => log.warn(`[component] resolve failed: ${e.message}`))
      .finally(() => {
        this.prefetching = null
        this.push()
      })
  }

  /** 解析下载计划：版本、地址、上游哈希、体积。PLAN_TTL 内复用；fresh 为 true 时重新解析（检查更新、重新安装） */
  private async resolve(names: readonly ComponentName[], fresh = false): Promise<ComponentPlan[]> {
    const out: ComponentPlan[] = []
    for (const name of names) {
      const hit = this.plans.get(name)
      if (!fresh && hit && Date.now() - hit.at < PLAN_TTL) {
        out.push(hit.plan)
        continue
      }
      const plan = name === 'yt-dlp' ? await this.resolveYtdlp() : await this.resolveFfmpeg()
      await Promise.all(plan.files.map(async (f) => (f.size = await remoteSize(f.url))))
      this.plans.set(name, { at: Date.now(), plan })
      out.push(plan)
    }
    return out
  }

  /** yt-dlp：releases/latest 重定向到 tag，再取同一个 release 的 SHA2-256SUMS */
  private async resolveYtdlp(): Promise<ComponentPlan> {
    const asset = this.ytdlp!
    const location = await redirectTarget(YTDLP_LATEST)
    const tag = parseYtdlpTag(location)
    if (!tag) throw new InstallError('network', `unexpected release redirect (${location.slice(0, 120)})`)
    const sums = await fetchText(ytdlpFileUrl(tag, YTDLP_CHECKSUMS))
    return { name: 'yt-dlp', version: tag, files: [{ url: ytdlpFileUrl(tag, asset.asset), sha256: checksumOf(sums, asset.asset) }] }
  }

  /**
   * FFmpeg：martin-riedl 的 redirect/latest 重定向到具体构建（地址里带版本），旁边的 <文件>.sha256 是哈希；
   * FFmpeg-Builds 的 latest release 每天重新构建、文件名不变，哈希在 checksums.sha256 里
   */
  private async resolveFfmpeg(): Promise<ComponentPlan> {
    const src = this.ffmpeg!
    if (src.kind === 'ffmpeg-builds') {
      const sums = await fetchText(`${FFMPEG_BUILDS}/${FFMPEG_BUILDS_CHECKSUMS}`)
      return { name: 'ffmpeg', files: [{ url: `${FFMPEG_BUILDS}/${src.asset}`, sha256: checksumOf(sums, src.asset) }] }
    }
    const files: RemoteFile[] = []
    let version: string | undefined
    for (const binary of ['ffmpeg', 'ffprobe'] as const satisfies readonly FfmpegBinary[]) {
      const location = await redirectTarget(martinRiedlLatest(src, binary))
      const target = parseMartinRiedlLocation(location, src, binary)
      if (!target) throw new InstallError('network', `unexpected ffmpeg redirect (${location.slice(0, 120)})`)
      // ffmpeg 和 ffprobe 要是同一个版本；两次请求之间正好发布了新版本时，下次再装
      if (version && version !== target.version) throw new InstallError('network', 'ffmpeg and ffprobe versions differ')
      version = target.version
      const sums = await fetchText(`${target.url}.sha256`)
      files.push({ url: target.url, sha256: checksumOf(sums, `${binary}.zip`) })
    }
    return { name: 'ffmpeg', version, files }
  }

  /** 首次安装（download:install-components）：装没装的组件；force 为重新安装全部（设置里的"重新安装"） */
  install(force = false): Promise<boolean> {
    const names = COMPONENT_NAMES.filter((n) => force || !this.entries[n])
    return this.runTask(() => this.installAll(names, force))
  }

  /**
   * 检查更新：只有装过组件的才检查（download 6.4）。yt-dlp 有新版本就装；FFmpeg 不自动更新，被删掉了才重新装。
   * reason 为 failure 时 10 分钟内只检查一次
   */
  check(reason: 'startup' | 'interval' | 'failure' | 'user'): Promise<boolean> | null {
    if (!this.installed() && reason !== 'user') return null
    if (reason === 'failure') {
      if (Date.now() - this.lastFailureCheck < FAILURE_CHECK_GAP) return null
      this.lastFailureCheck = Date.now()
    }
    if (!this.installed()) return this.install(false)
    log.info(`[component] check (${reason})`)
    return this.runTask(async () => {
      const [plan] = await this.resolve(['yt-dlp'], true)
      this.lastCheck = Date.now()
      if (plan.version === this.current['yt-dlp']) {
        log.info(`[component] yt-dlp ${plan.version} is up to date`)
        this.failure = undefined
        return true
      }
      return this.installAll(['yt-dlp'], false)
    })
  }

  private runTask(fn: () => Promise<boolean>): Promise<boolean> {
    this.task ??= fn()
      .catch((e: unknown) => {
        const err = e instanceof InstallError ? e : new InstallError('download', e instanceof Error ? e.message : String(e))
        this.recordFailure(err)
        return false
      })
      .finally(() => {
        this.task = null
        this.progress = undefined
        this.push()
      })
    this.push()
    return this.task
  }

  /** 记下失败的具体原因，state().failure 推给页面显示（日志保留原来的 [component] failed 格式） */
  private recordFailure(err: InstallError) {
    this.failure = {
      kind: err.kind,
      component: err.component,
      file: err.file,
      detail: err.message.replace(/\s+/g, ' ').trim().slice(0, 300),
      downloaded: err.downloaded && err.downloaded > 0 ? err.downloaded : undefined,
      size: err.size,
      attempts: err.attempts && err.attempts > 1 ? err.attempts : undefined,
      at: Date.now(),
    }
    log.warn(`[component] failed (${err.kind}): ${err.message}`)
  }

  private async installAll(names: readonly ComponentName[], fresh: boolean): Promise<boolean> {
    if (!this.supported()) return false
    this.progress = 0
    const firstInstall = !this.installed()
    let plans: ComponentPlan[]
    try {
      plans = await this.resolve(names, fresh)
    } catch (e) {
      if (firstInstall) track('component_install', { result: (e as InstallError).kind === 'verify' ? 'verify' : 'download' })
      throw e
    }
    return this.installResolved(plans, (plan, report) => this.installComponent(plan, report))
  }

  /**
   * 从浏览器里手动下载的 zip 安装一个组件（设置 → 下载 → 组件 → 从本地文件安装）。
   * 主进程弹出文件选择框（可多选），按计划里的上游 SHA-256 核对选中的文件，再和自动下载一样解压、自检、切换版本。
   * 返回 canceled 时不算失败，保留上一次的失败信息。
   */
  async importLocal(name: ComponentName, win: BrowserWindow | null): Promise<{ ok: boolean; canceled?: boolean }> {
    if (this.task || !this.supported()) return { ok: false }
    let canceled = false
    this.progress = 0
    const ok = await this.runTask(async () => {
      let plans: ComponentPlan[]
      try {
        plans = await this.resolve([name])
      } catch (e) {
        track('component_install', { result: 'download' })
        throw e
      }
      const opts: Electron.OpenDialogOptions = {
        title: tr('downloadComponentChooseFiles'),
        defaultPath: app.getPath('downloads'),
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled || r.filePaths.length === 0) {
        canceled = true
        return false
      }
      const files = r.filePaths
      return this.installResolved(plans, (plan, report) => this.installComponent(plan, report, files))
    })
    return canceled ? { ok: false, canceled: true } : { ok }
  }

  /**
   * 安装已经解析好计划的组件，全部成功后原子写入 current.json 并切换版本（download 6.4）。
   * 失败时保留计划（设置里还能看到下载地址、手动下载入口）和 .part（下次续传）。
   */
  private async installResolved(
    plans: ComponentPlan[],
    installOne: (plan: ComponentPlan, report: (url: string, n: number) => void) => Promise<{ version: string; exe: string }>,
  ): Promise<boolean> {
    const totalSize = () => plans.reduce((s, p) => s + p.files.reduce((t, f) => t + (f.size ?? 0), 0), 0)
    const done = new Map<string, number>()
    let lastPush = 0
    const report = (url: string, n: number) => {
      done.set(url, n)
      const total = totalSize()
      if (total) this.progress = Math.min(1, [...done.values()].reduce((a, b) => a + b, 0) / total)
      if (Date.now() - lastPush > 250) {
        lastPush = Date.now()
        this.push()
      }
    }
    const next: CurrentVersions = { ...this.current }
    try {
      for (const plan of plans) {
        const { version, exe } = await installOne(plan, report)
        if (this.current[plan.name] && this.current[plan.name] !== version) next.previous = { ...next.previous, [plan.name]: this.current[plan.name] }
        next[plan.name] = version
        this.entries[plan.name] = exe
      }
    } catch (e) {
      const err = e instanceof InstallError ? e : new InstallError('download', e instanceof Error ? e.message : String(e))
      track('component_install', { result: err.kind === 'network' ? 'download' : err.kind })
      // current.json 只在全部成功后写入，装了一半的不切换
      await this.checkInstalled()
      throw err
    }
    // 原子写入 current.json，新任务使用新版本；正在运行的任务用的是旧版本目录，不受影响
    await writeAtomic(currentFile(), JSON.stringify(next, null, 2))
    this.current = next
    await this.checkInstalled()
    this.failure = undefined
    this.lastCheck = Date.now()
    // 解析好的计划只用一次：装完后下次重新解析（FFmpeg-Builds 每天重建，文件名不变、哈希会变）
    for (const p of plans) this.plans.delete(p.name)
    track('component_install', { result: 'ok' })
    this.schedule()
    return this.installed()
  }

  /**
   * 把用户选的本地文件和计划里的上游文件按 SHA-256 对上（不依赖文件名和顺序）。
   * 哈希对不上、少选了文件都按 verify 失败，并说明是哪个文件。
   */
  private async matchLocalFiles(plan: ComponentPlan, paths: string[]): Promise<string[]> {
    const expected = new Map(plan.files.map((f) => [f.sha256, f]))
    const found = new Map<string, string>()
    const fail = (file: string, message: string) => {
      const e = new InstallError('verify', message)
      e.file = file
      return e
    }
    for (const path of paths) {
      const name = basename(path)
      let size: number
      try {
        const s = await stat(path)
        if (!s.isFile()) continue
        size = s.size
      } catch (e) {
        throw fail(name, `cannot read ${name}: ${(e as Error).message}`)
      }
      if (size > MAX_FILE_SIZE) throw fail(name, `${name} is larger than ${MAX_FILE_SIZE} bytes`)
      if (size === 0) throw fail(name, `${name} is empty`)
      let sha: string
      try {
        sha = await sha256File(path)
      } catch (e) {
        throw fail(name, `cannot read ${name}: ${(e as Error).message}`)
      }
      if (!expected.has(sha)) {
        const want = plan.files.map((f) => urlFileName(f.url)).join(', ')
        throw fail(name, `selected ${name} does not match the upstream SHA-256 of ${want}`)
      }
      found.set(sha, path)
    }
    const out = plan.files.map((f) => {
      const path = found.get(f.sha256)
      if (!path) {
        const name = urlFileName(f.url)
        throw fail(name, `selected files do not include ${name} (SHA-256 ${f.sha256.slice(0, 12)}…)`)
      }
      return path
    })
    log.info(`[component] using local files for ${plan.name}: ${out.map((p) => basename(p)).join(', ')}`)
    return out
  }

  /**
   * 下载、校验、解压到临时目录，自检通过后改名为版本目录（download 6.4、6.5）。
   * localFiles 为手动下载时用户选的文件（按 SHA-256 对上 plan.files 的顺序），不再请求网络。
   * 版本：yt-dlp 用 tag，martin-riedl 用地址里的版本；FFmpeg-Builds 用 ffmpeg -version 的版本
   */
  private async installComponent(
    plan: ComponentPlan,
    report: (url: string, n: number) => void,
    localFiles?: string[],
  ): Promise<{ version: string; exe: string }> {
    const stage = join(root(), plan.name, `.stage-${randomBytes(4).toString('hex')}`)
    // .part 按期望的 SHA-256 命名，重试和重启后都从同一个文件续传；成功装好后才删除
    const parts = plan.files.map((f) => partFile(f.sha256))
    try {
      let downloads: string[]
      if (localFiles) {
        downloads = await this.matchLocalFiles(plan, localFiles)
      } else {
        downloads = []
        for (let i = 0; i < plan.files.length; i++) {
          const f = plan.files[i]
          const name = urlFileName(f.url)
          let got = 0
          log.info(`[component] download ${new URL(f.url).host}${new URL(f.url).pathname}`)
          try {
            await downloadResumable({
              url: f.url,
              sha256: f.sha256,
              part: parts[i],
              size: f.size,
              maxSize: MAX_FILE_SIZE,
              attempts: DOWNLOAD_ATTEMPTS,
              idleTimeout: DOWNLOAD_IDLE_TIMEOUT,
              retryBaseDelay: DOWNLOAD_RETRY_BASE_DELAY,
              fetch: (url, init) => youtubeSession().fetch(url, init),
              onBytes: (n) => {
                got = n
                report(f.url, n)
              },
              onTotal: (n) => {
                if (f.size !== n) {
                  f.size = n
                  report(f.url, got)
                }
              },
              onLog: (m) => log.info(`[component] ${m}`),
              onRetry: (r) =>
                log.warn(`[component] download ${r.attempt}/${r.attempts} failed (${r.reason}); retry in ${r.delay}ms with ${r.downloaded} bytes kept`),
            })
          } catch (e) {
            const err =
              e instanceof TransferError
                ? new InstallError(e.kind, e.message)
                : e instanceof InstallError
                  ? e
                  : new InstallError('download', e instanceof Error ? e.message : String(e))
            if (e instanceof TransferError) {
              err.downloaded = e.downloaded
              err.size = e.size ?? f.size
              err.attempts = e.attempts
            }
            err.component ??= plan.name
            err.file ??= name
            throw err
          }
          downloads.push(parts[i])
        }
      }
      let entry: string
      if (plan.name === 'yt-dlp') {
        entry = this.ytdlp!.entry
        await extractZip(await readFile(downloads[0]), stage).catch((e: Error) => {
          throw new InstallError('download', `extract: ${e.message}`)
        })
      } else {
        const src = this.ffmpeg!
        const exe = process.platform === 'win32' ? '.exe' : ''
        entry = `ffmpeg${exe}`
        const extract = (zip: string, map: Record<string, string>) =>
          extractEntries(zip, map).catch((e: Error) => {
            throw new InstallError('download', `extract: ${e.message}`)
          })
        if (src.kind === 'ffmpeg-builds') {
          const map: Record<string, string> = {}
          for (const [inZip, out] of Object.entries(ffmpegBuildsEntries(src))) map[inZip] = join(stage, out)
          await extract(downloads[0], map)
        } else {
          await extract(downloads[0], { ffmpeg: join(stage, 'ffmpeg') })
          await extract(downloads[1], { ffprobe: join(stage, 'ffprobe') })
        }
      }
      const exePath = join(stage, ...entry.split('/'))
      if (!existsSync(exePath)) throw new InstallError('selftest', `entry ${entry} missing`)
      let version = plan.version
      if (plan.name === 'yt-dlp') {
        log.info(`[component] yt-dlp self test: ${await selfTest(exePath, ['--version'])}`)
      } else {
        const out = await selfTest(exePath, ['-version'])
        // yt-dlp 提取音频、嵌入封面时还要用 ffprobe，和 ffmpeg 放在同一个目录里
        await selfTest(join(stage, `ffprobe${process.platform === 'win32' ? '.exe' : ''}`), ['-version'])
        log.info(`[component] ffmpeg self test: ${out}`)
        version ??= ffmpegVersionLabel(out) ?? `build-${plan.files[0].sha256.slice(0, 12)}`
      }
      if (!version) throw new InstallError('selftest', 'unknown version')
      await writeFile(join(stage, '.entry'), entry)
      await writeFile(join(stage, SOURCE_FILE), JSON.stringify({ urls: plan.files.map((f) => f.url) }))
      // 同一个版本重新安装时替换原目录（设置里的"重新安装"，有任务在下载时不允许）
      const dest = versionDir(plan.name, version)
      await retryWindowsFs(`remove old ${plan.name} ${version}`, () => rm(dest, { recursive: true, force: true }))
      await retryWindowsFs(`rename ${plan.name} ${version}`, () => rename(stage, dest))
      // 装好并切换目录后才删续传用的 .part；失败时保留，下次接着下
      if (!localFiles) for (const part of parts) await rm(part, { force: true }).catch(() => {})
      log.info(`[component] ${plan.name} ${version} ready`)
      return { version, exe: join(dest, ...entry.split('/')) }
    } catch (e) {
      await retryWindowsFs(`remove ${plan.name} stage`, () => rm(stage, { recursive: true, force: true })).catch(() => {})
      const err = e instanceof InstallError ? e : new InstallError('download', e instanceof Error ? e.message : String(e))
      err.component ??= plan.name
      if (!err.file && plan.files.length === 1) err.file = urlFileName(plan.files[0].url)
      // 解压 / 自检失败时文件已经下完：.part 还在，重试会直接复用，告诉用户已保留的进度
      if (!localFiles && err.downloaded === undefined) {
        let kept = 0
        for (const part of parts) {
          try {
            const s = await stat(part)
            if (s.isFile()) kept += s.size
          } catch {
            // 没有这个临时文件
          }
        }
        if (kept > 0) err.downloaded = kept
      }
      throw err
    }
  }

  /**
   * 启动时清理 .tmp：按 sha256 命名的 .part 是续传用的（上次退出或崩溃时留下的），要保留；
   * 旧版本随机命名的 .download、空文件、目录和超过 PART_TTL 的才算残留清掉。
   */
  private async cleanupOldParts() {
    let names: string[]
    try {
      names = await readdir(tmpDir())
    } catch {
      return
    }
    const now = Date.now()
    for (const n of names) {
      const file = join(tmpDir(), n)
      try {
        const s = await stat(file)
        const resumable = s.isFile() && partNameRe.test(n) && s.size > 0 && s.size <= MAX_FILE_SIZE
        if (resumable && now - s.mtimeMs <= PART_TTL) continue
        await rm(file, { recursive: true, force: true })
        log.info(`[component] removed stale temp ${n} (${s.size} bytes)`)
      } catch (e) {
        log.warn(`[component] cleanup temp ${n} failed: ${(e as Error).message}`)
      }
    }
  }

  /** 删除不在使用的旧版本，保留上一个版本（download 6.4 最后一步）；中途退出留下的 .stage-* 目录一并删除 */
  private async cleanupOldVersions() {
    for (const name of COMPONENT_NAMES) {
      const keep = new Set([this.current[name], this.current.previous?.[name]].filter(Boolean) as string[])
      let names: string[]
      try {
        names = await readdir(join(root(), name))
      } catch {
        continue
      }
      for (const v of names) {
        if (keep.has(v)) continue
        const dir = join(root(), name, v)
        try {
          if (!(await stat(dir)).isDirectory()) continue
          await rm(dir, { recursive: true, force: true })
          log.info(`[component] removed ${name} ${v}`)
        } catch (e) {
          log.warn(`[component] remove ${name} ${v} failed:`, (e as Error).message)
        }
      }
    }
  }
}

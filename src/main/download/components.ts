import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, net, shell } from 'electron'
import {
  COMPONENT_NAMES,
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
  type ComponentName,
  type ComponentsError,
  type ComponentsState,
  type CurrentVersions,
  type FfmpegBinary,
} from '../../shared/components'
import { track } from '../analytics'
import { log } from '../log'
import { youtubeSession } from '../session'
import { extractEntries, extractZip } from '../update/archive'
import { ProcessRun } from './runner'

/**
 * 下载组件（docs/components.md，specs/download-videos.md 第 6 节，下文"download x.y"）：yt-dlp（onedir 包）和 FFmpeg（ffmpeg + ffprobe）。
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
const DOWNLOAD_TIMEOUT = 30 * 60_000
const SELFTEST_TIMEOUT = 30_000
/** 单个文件的体积上限，防止异常的响应把磁盘写满（最大的是 Windows x64 的 FFmpeg 整包，2026-12 约 206 MB） */
const MAX_FILE_SIZE = 600 * 1024 * 1024
/** 解析好的下载计划（版本、地址、哈希、体积）在这段时间内复用：弹层打开时先解析一次显示体积，点"下载组件"时不用再查 */
const PLAN_TTL = 10 * 60_000

const root = () => join(app.getPath('userData'), 'components')
const currentFile = () => join(root(), 'current.json')
const tmpDir = () => join(root(), '.tmp')
export const componentsCacheDir = () => join(root(), 'cache')
const versionDir = (name: ComponentName, version: string) => join(root(), name, version)
/** 版本目录里记下当时的下载地址，设置里显示（2026-12-18） */
const SOURCE_FILE = '.source.json'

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

/**
 * 重定向的目标地址，不跟随。yt-dlp 的 releases/latest、martin-riedl 的 redirect/latest 都靠它拿到具体版本。
 * session.fetch 不支持 redirect: 'manual'（直接报错），也拿不到跳转后的地址，所以用 net.request 的 redirect 事件
 */
function redirectTarget(url: string): Promise<string> {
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
      reject(new InstallError('network', e.message))
    })
    req.end()
  })
}

async function fetchText(url: string): Promise<string> {
  let res: Response
  try {
    res = await youtubeSession().fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT), cache: 'no-store' })
  } catch (e) {
    throw new InstallError('network', (e as Error).message)
  }
  if (!res.ok) throw new InstallError('network', `HTTP ${res.status} (${new URL(url).host})`)
  return res.text()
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

/** 下载到 dest，边下载边算 SHA-256；完成后和上游校验文件比对（download 6.4）。onBytes 报告这个文件已下载的字节数 */
async function downloadFile(file: RemoteFile, dest: string, onBytes: (n: number) => void): Promise<void> {
  await mkdir(dirname(dest), { recursive: true })
  let res: Response
  try {
    res = await youtubeSession().fetch(file.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT), cache: 'no-store' })
  } catch (e) {
    throw new InstallError('network', (e as Error).message)
  }
  if (!res.ok || !res.body) throw new InstallError('network', `HTTP ${res.status} (${new URL(file.url).host})`)
  const hash = createHash('sha256')
  const out = createWriteStream(dest)
  const write = (chunk: Uint8Array) => new Promise<void>((resolve, reject) => out.write(chunk, (e) => (e ? reject(e) : resolve())))
  let size = 0
  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      size += value.length
      if (size > MAX_FILE_SIZE) throw new InstallError('download', 'file too large')
      hash.update(value)
      await write(value)
      onBytes(size)
    }
  } catch (e) {
    out.destroy()
    if (e instanceof InstallError) throw e
    throw new InstallError('network', (e as Error).message)
  }
  await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())))
  if (hash.digest('hex') !== file.sha256) throw new InstallError('verify', `checksum mismatch (${new URL(file.url).pathname.split('/').pop()}, ${size} bytes)`)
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
  private lastError: ComponentsError | undefined
  private plans = new Map<ComponentName, { at: number; plan: ComponentPlan }>()
  private prefetching: Promise<void> | null = null
  private lastFailureCheck = 0
  private timers: NodeJS.Timeout[] = []
  private readonly ytdlp = ytdlpAsset(process.platform, process.arch)
  private readonly ffmpeg = ffmpegSource(process.platform, process.arch)

  constructor(private readonly notify: (s: ComponentsState) => void) {}

  /** 启动时读当前版本，清理下载残留和不再使用的旧版本；装过组件的才定时检查更新（download 6.4） */
  async init() {
    await rm(tmpDir(), { recursive: true, force: true }).catch(() => {})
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
    const base = { versions, lastCheck: this.lastCheck, error: this.lastError, details: this.details() }
    if (this.installed()) return { ...base, status: 'ready', updating: !!this.task, progress: this.task ? this.progress : undefined }
    if (this.task) return { ...base, status: 'installing', progress: this.progress, downloadSize: this.downloadSize() }
    if (!this.supported()) return { ...base, status: 'unsupported' }
    if (this.lastError) return { ...base, status: 'error', downloadSize: this.downloadSize() }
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
        return true
      }
      return this.installAll(['yt-dlp'], false)
    })
  }

  private runTask(fn: () => Promise<boolean>): Promise<boolean> {
    this.task ??= fn()
      .catch((e: Error) => {
        const err = e instanceof InstallError ? e : new InstallError('download', e.message)
        this.lastError = err.kind
        log.warn(`[component] failed (${err.kind}): ${err.message}`)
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
    const total = plans.reduce((s, p) => s + p.files.reduce((t, f) => t + (f.size ?? 0), 0), 0)
    const done = new Map<string, number>()
    let lastPush = 0
    const report = (url: string, n: number) => {
      done.set(url, n)
      if (total) this.progress = Math.min(1, [...done.values()].reduce((a, b) => a + b, 0) / total)
      if (Date.now() - lastPush > 250) {
        lastPush = Date.now()
        this.push()
      }
    }
    const next: CurrentVersions = { ...this.current }
    try {
      for (const plan of plans) {
        const { version, exe } = await this.installComponent(plan, report)
        if (this.current[plan.name] && this.current[plan.name] !== version) next.previous = { ...next.previous, [plan.name]: this.current[plan.name] }
        next[plan.name] = version
        this.entries[plan.name] = exe
      }
    } catch (e) {
      const err = e instanceof InstallError ? e : new InstallError('download', (e as Error).message)
      track('component_install', { result: err.kind === 'network' ? 'download' : err.kind })
      // current.json 只在全部成功后写入，装了一半的不切换；已经装好的版本目录下次可以复用
      await this.checkInstalled()
      throw err
    } finally {
      // 解析好的计划只用一次：装完（或失败）后下次重新解析
      for (const p of plans) this.plans.delete(p.name)
    }
    // 原子写入 current.json，新任务使用新版本；正在运行的任务用的是旧版本目录，不受影响
    await writeAtomic(currentFile(), JSON.stringify(next, null, 2))
    this.current = next
    await this.checkInstalled()
    this.lastError = undefined
    this.lastCheck = Date.now()
    track('component_install', { result: 'ok' })
    this.schedule()
    return this.installed()
  }

  /**
   * 下载、校验、解压到临时目录，自检通过后改名为版本目录（download 6.4、6.5）。
   * 版本：yt-dlp 用 tag，martin-riedl 用地址里的版本；FFmpeg-Builds 用 ffmpeg -version 的版本
   */
  private async installComponent(plan: ComponentPlan, report: (url: string, n: number) => void): Promise<{ version: string; exe: string }> {
    const stage = join(root(), plan.name, `.stage-${randomBytes(4).toString('hex')}`)
    const downloads: string[] = []
    try {
      for (const f of plan.files) {
        const file = join(tmpDir(), `${plan.name}-${randomBytes(4).toString('hex')}.download`)
        downloads.push(file)
        log.info(`[component] download ${new URL(f.url).host}${new URL(f.url).pathname}`)
        await downloadFile(f, file, (n) => report(f.url, n))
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
      await rm(dest, { recursive: true, force: true })
      await rename(stage, dest)
      log.info(`[component] ${plan.name} ${version} ready`)
      return { version, exe: join(dest, ...entry.split('/')) }
    } catch (e) {
      await rm(stage, { recursive: true, force: true }).catch(() => {})
      throw e
    } finally {
      for (const f of downloads) await rm(f, { force: true }).catch(() => {})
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

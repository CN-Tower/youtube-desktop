import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, readdir, rm, stat, statfs } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, dialog, Notification, powerSaveBlocker, shell, type BrowserWindow } from 'electron'
import type { ComponentsState } from '../../shared/components'
import { DOWNLOAD_ERROR_TEXT } from '../../shared/download-text'
import {
  aggregateProgress,
  buildArgs,
  classifyError,
  createProgressTracker,
  downloadTarget,
  fileExt,
  isActiveState,
  isAudioQuality,
  isDownloadQuality,
  isRecordId,
  isTaskFile,
  isWatched,
  MEDIA_TYPES,
  OPEN_FILE_EXTS,
  parseLine,
  proxyFromPac,
  qualityKind,
  redactArgs,
  suggestsComponentUpdate,
  taskFileMarker,
  toTask,
  trackLine,
  watchUrl,
  type CommonArgsOptions,
  type DownloadControlAction,
  type DownloadErrorCode,
  type DownloadRecord,
  type DownloadsPageEntry,
  type DownloadStartResult,
  type DownloadStorage,
  type DownloadTask,
  type LocalAction,
  type LocalOpenResult,
  type ProbeResult,
  type ProgressSnapshot,
  type ProgressTracker,
} from '../../shared/download'
import { translate } from '../../shared/i18n'
import type { PushChannels } from '../../shared/ipc'
import { track } from '../analytics'
import { IS_DEV, IS_WIN } from '../env'
import { onInvoke, onSend, type Caller } from '../ipc-router'
import { log } from '../log'
import { youtubeSession } from '../session'
import { settings } from '../settings'
import { ComponentManager, componentsCacheDir } from './components'
import { cleanupCookieDirs, exportCookies, type CookieFile } from './cookies'
import { Library, thumbsDir } from './library'
import { grantedRecord, grantMedia, registerMediaProtocol, revokeRecord } from './media-protocol'
import { LOCAL_PLAYER_URL } from './pages'
import { Prober } from './probe'
import { ProcessRun } from './runner'
import { jsRuntimePath } from './runtime'

/**
 * 视频下载（specs/2026-12-17-download-videos.md，下文"download x.y"）：DownloadService 管任务队列、并发、持久化、推送、
 * 防休眠和退出处理；一个任务一个 yt-dlp 进程（runner.ts）；组件在 components.ts；下载记录和缩略图在 library.ts；
 * 本地播放的 ytdc-media 协议在 media-protocol.ts。日志前缀 [download]、[component]、[media]。
 * 日志只记任务 ID、视频 ID、错误码和最后一条 ERROR 行；命令行去掉 --cookies 和 --proxy 的值（download 15）。
 */

/** 进度推送节流：每秒最多 4 次；状态变化立即推送（download 12） */
const PUSH_GAP = 250
/** 机器人验证是间歇出现的（2026-12-17 实测同一出口约一半请求被要求验证）：自动重试 2 次 */
const BOT_RETRY_DELAYS = [5000, 15000]
/** 剩余空间小于估计体积的 2 倍时提示（合并时音视频和输出文件同时存在，download 8） */
const SPACE_FACTOR = 2
/** 退出时最多等 3s 让 yt-dlp 退出（download 7.8） */
const QUIT_WAIT = 3000
/** 默认保存目录：系统下载目录下的子目录，下载的视频不和别的下载文件混在一起（2026-12-18） */
const DEFAULT_SUBDIR = 'youtube-desktop'

export interface DownloadHooks {
  /** 推送到主页面和播放页 */
  push<C extends 'download:tasks' | 'download:components-state'>(channel: C, payload: PushChannels[C]): void
  /** 在播放页播放本地文件（download 11.1） */
  openLocal(id: string): void
  /** 当前播放页正在播放的本地记录 ID */
  playingRecord(): string | null
  closePlayer(): Promise<void>
  /** 在播放页打开原视频 */
  openOnline(url: string): void
  openDownloadsPage(focus: string | undefined, entry: DownloadsPageEntry): void
  /** 下载管理 modal 打开着 */
  onDownloadsPage(): boolean
  playerTheme(): 'dark' | 'light'
  mainWindow(): BrowserWindow | null
}

interface ActiveTask {
  run: ProcessRun | null
  tracker: ProgressTracker
  snapshot: ProgressSnapshot
  /** 用户暂停、取消，或者退出客户端 */
  stop?: 'pause' | 'cancel' | 'quit'
  /** 机器人验证后等待重试：stop() 时提前结束等待 */
  wake?: () => void
  cookies?: CookieFile | null
}

const lang = () => settings().get().language
const tr = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate(lang(), key, params)

export class DownloadService {
  readonly library = new Library()
  readonly components: ComponentManager
  private readonly prober: Prober
  private readonly active = new Map<string, ActiveTask>()
  private blocker: number | null = null
  private lastPush = 0
  private pushTimer: NodeJS.Timeout | null = null
  private quitConfirmed = false
  /** 进行中的任务被"删除"：进程结束、中间文件删掉后，把记录也移除 */
  private removeAfterCancel = new Set<string>()
  private quitDialog: Promise<boolean> | null = null

  constructor(private readonly hooks: DownloadHooks) {
    this.components = new ComponentManager((s) => this.hooks.push('download:components-state', s))
    this.prober = new Prober(async () => {
      const paths = this.components.paths()
      return paths ? { ytdlp: paths.ytdlp, common: await this.commonOptions(paths.ffmpegDir) } : null
    })
  }

  /** 组件清单、当前版本读完之后 resolve */
  ready: Promise<void> = Promise.resolve()

  /**
   * app ready 后、注册 IPC 之前调用：下载记录同步读出（页面加载时就要 download:list），
   * 组件状态在后台读，download:components 等它读完
   */
  init() {
    this.library.load()
    registerMediaProtocol()
    settings().onChange((next, prev) => {
      if (next.download.concurrency !== prev.download.concurrency) this.schedule()
    })
    this.ready = (async () => {
      await cleanupCookieDirs()
      await this.components.init()
      if (await this.library.refreshFiles()) this.pushTasks(true)
    })().catch((e) => log.error('[download] init failed', e))
  }

  // ---- 公共参数 ----

  /** 保存目录：设置里的目录；空字符串为默认目录，系统下载目录下的 youtube-desktop（如 ~/Downloads/youtube-desktop） */
  saveDir() {
    return settings().get().download.dir || this.defaultDir()
  }

  private defaultDir() {
    return join(app.getPath('downloads'), DEFAULT_SUBDIR)
  }

  /**
   * 默认目录不存在时创建（第一次下载、打开保存位置时）。用户自己选的目录不存在时不自动创建：
   * 开始下载时报 dir，提示重新选择（download 13）
   */
  private async ensureDir(dir: string) {
    if (dir === this.defaultDir()) await mkdir(dir, { recursive: true }).catch((e: Error) => log.warn('[download] create default dir failed:', e.message))
    return dir
  }

  /**
   * yt-dlp 不读 Electron 分区的代理，也不认 macOS 的系统代理设置：每个任务开始时用 resolveProxy 拿到
   * Chromium 实际使用的代理，再转成 --proxy（download 7.5）。跟随系统、直连、自定义和 YTDC_PROXY 都只走这一条路径
   */
  private async proxy(): Promise<string> {
    try {
      return proxyFromPac(await youtubeSession().resolveProxy('https://www.youtube.com'))
    } catch {
      return ''
    }
  }

  private async commonOptions(ffmpegDir: string, cookiesFile?: string): Promise<CommonArgsOptions> {
    return { cacheDir: componentsCacheDir(), jsRuntime: jsRuntimePath(), ffmpegDir, proxy: await this.proxy(), cookiesFile }
  }

  // ---- 推送 ----

  tasks(): DownloadTask[] {
    return this.library.all().map((r) => {
      const a = this.active.get(r.id)
      return toTask(r, {
        ...(a && r.state === 'running' ? a.snapshot : {}),
        fileExists: r.state === 'done' ? this.library.fileExists(r.id) : undefined,
        hasThumb: this.library.thumbExists(r.id) || undefined,
      })
    })
  }

  /** urgent：状态变化，立即推送；否则按 PUSH_GAP 节流 */
  private pushTasks(urgent = false) {
    const send = () => {
      this.pushTimer = null
      this.lastPush = Date.now()
      this.hooks.push('download:tasks', this.tasks())
    }
    if (urgent) {
      if (this.pushTimer) clearTimeout(this.pushTimer)
      send()
      return
    }
    if (this.pushTimer) return
    const wait = Math.max(0, this.lastPush + PUSH_GAP - Date.now())
    this.pushTimer = setTimeout(send, wait)
  }

  /** 主窗口重新获得焦点、下载管理 modal 打开时：重新确认文件是否还在（download 10.4） */
  async onMainFocus() {
    if (!this.hooks.onDownloadsPage()) return
    if (await this.library.refreshFiles()) this.pushTasks(true)
  }

  // ---- 开始 ----

  async probe(raw: unknown): Promise<ProbeResult> {
    await this.ready
    const target = downloadTarget(raw)
    if (!target) return { ok: false, error: 'unavailable' }
    if (!this.components.paths()) return { ok: false, error: 'components' }
    return this.prober.probe(target.videoId, target.url)
  }

  /**
   * download:start（download 8）：地址经 downloadTarget 重建；同一视频、同一画质已经在排队或进行中时不新建任务；
   * 保存目录不存在或不可写时提示重新选择（不静默改回默认目录）；剩余空间小于估计体积的 2 倍时提示，用户可以继续
   */
  async start(p: { url?: unknown; quality?: unknown; force?: unknown } | undefined): Promise<DownloadStartResult> {
    await this.ready
    const target = downloadTarget(p?.url)
    const quality = p?.quality
    if (!target || !isDownloadQuality(quality)) return { ok: false, error: 'invalid' }
    if (!this.components.paths()) return { ok: false, error: 'components' }
    const existing = this.library.all().find((r) => r.videoId === target.videoId && r.quality === quality && isActiveState(r.state))
    if (existing) {
      if (existing.state === 'paused') this.control(existing.id, 'resume')
      return { ok: true, id: existing.id, existing: true }
    }
    const dir = await this.ensureDir(this.saveDir())
    if (!(await writableDir(dir))) {
      log.warn('[download] save dir not writable')
      return { ok: false, error: 'dir' }
    }
    const info = await this.prober.cached(target.videoId)
    const estimate = info?.qualities[quality]?.size
    if (estimate && p?.force !== true) {
      const free = await freeSpace(dir)
      if (free !== undefined && free < estimate * SPACE_FACTOR) return { ok: false, error: 'low-space', freeBytes: free, needBytes: estimate }
    }
    const rec: DownloadRecord = {
      id: randomBytes(8).toString('hex'),
      videoId: target.videoId,
      title: info?.title ?? '',
      channel: info?.channel ?? '',
      durationSec: info?.durationSec ?? 0,
      quality,
      state: 'queued',
      tag: await this.pickTag(target.videoId, dir),
      kind: qualityKind(quality),
      createdAt: Date.now(),
      dir,
    }
    if (estimate) rec.bytesTotal = estimate
    this.library.add(rec)
    log.info(`[download] queued ${rec.id} ${rec.videoId} ${quality}`)
    track('download_start', { quality })
    // 用户选了别的画质并开始下载后写回设置，下次默认选中（download 9.1）
    if (settings().get().download.quality !== quality) settings().set({ download: { quality } })
    this.pushTasks(true)
    this.schedule()
    return { ok: true, id: rec.id }
  }

  /**
   * 文件名序号：同一视频再次下载时文件名会和已下载的重名，yt-dlp 会跳过下载（"has already been downloaded"）。
   * 找一个保存目录里没有被占用、其它记录也没在用的序号，第一次下载不加后缀，之后是" (2)"" (3)"……
   */
  private async pickTag(videoId: string, dir: string): Promise<number> {
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      names = []
    }
    const used = new Set(this.library.all().filter((r) => r.videoId === videoId && r.state !== 'canceled').map((r) => r.tag))
    for (let tag = 1; tag < 1000; tag++) {
      if (used.has(tag)) continue
      const marker = taskFileMarker(videoId, tag)
      if (!names.some((n) => n.includes(marker))) return tag
    }
    return 1
  }

  // ---- 调度 ----

  private schedule() {
    const limit = settings().get().download.concurrency
    const queued = this.library
      .all()
      .filter((r) => r.state === 'queued' && !this.active.has(r.id))
      .sort((a, b) => a.createdAt - b.createdAt)
    for (const r of queued) {
      if (this.active.size >= limit) break
      void this.runTask(r.id)
    }
    this.updateBlocker()
  }

  /** 有任务进行中时防止系统休眠，全部结束后停止（download 7.8） */
  private updateBlocker() {
    const busy = this.active.size > 0
    if (busy && this.blocker === null) this.blocker = powerSaveBlocker.start('prevent-app-suspension')
    else if (!busy && this.blocker !== null) {
      powerSaveBlocker.stop(this.blocker)
      this.blocker = null
    }
  }

  private async runTask(id: string) {
    const rec = this.library.get(id)
    if (!rec || this.active.has(id)) return
    const task: ActiveTask = { run: null, tracker: createProgressTracker(isAudioQuality(rec.quality)), snapshot: { phase: 'extract' } }
    this.active.set(id, task)
    this.library.update(id, { state: 'running', error: undefined, errorDetail: undefined })
    this.pushTasks(true)
    this.updateBlocker()
    let outcome: { state: 'done' | 'paused' | 'canceled' | 'failed'; error?: DownloadErrorCode; detail?: string; filePath?: string }
    try {
      outcome = await this.execute(rec, task)
    } catch (e) {
      log.error(`[download] ${id} crashed`, e)
      outcome = { state: 'failed', error: 'unknown', detail: (e as Error).message.slice(0, 300) }
    } finally {
      await task.cookies?.dispose()
      this.active.delete(id)
    }
    await this.finish(id, outcome)
    this.updateBlocker()
    this.schedule()
  }

  /** 启动 yt-dlp 直到结束；机器人验证时等一会儿自动重试 */
  private async execute(rec: DownloadRecord, task: ActiveTask) {
    const paths = this.components.paths()
    if (!paths) return { state: 'failed' as const, error: 'components' as const }
    const dir = await this.ensureDir(rec.dir ?? this.saveDir())
    if (!(await writableDir(dir))) return { state: 'failed' as const, error: 'dir' as const }
    for (let attempt = 0; ; attempt++) {
      if (task.stop) return { state: task.stop === 'cancel' ? ('canceled' as const) : ('paused' as const) }
      if (settings().get().download.useAccount) {
        task.cookies = await exportCookies().catch((e: Error) => {
          log.warn('[download] export cookies failed:', e.message)
          return null
        })
      }
      const common = await this.commonOptions(paths.ffmpegDir, task.cookies?.file)
      const target = downloadTarget(watchUrl(rec.videoId))!
      const args = buildArgs({ ...common, url: target.url, quality: rec.quality, dir, tag: rec.tag, thumbDir: thumbsDir(), recordId: rec.id })
      log.info(`[download] start ${rec.id} ${rec.videoId} ${rec.quality} (yt-dlp ${paths.versions['yt-dlp']}${task.cookies ? ', account' : ''})`)
      // 命令行只在开发环境记录，去掉 --cookies 和 --proxy 的值（download 15）
      if (IS_DEV) log.info(`[download] args ${redactArgs(args).join(' ')}`)
      let filePath = ''
      let live = false
      task.tracker = createProgressTracker(isAudioQuality(rec.quality))
      task.snapshot = { phase: 'extract' }
      const run = new ProcessRun(paths.ytdlp, args, {
        onLine: (line) => {
          const parsed = parseLine(line)
          if (!parsed) return
          if (parsed.kind === 'file') filePath = parsed.path
          else if (parsed.kind === 'info') {
            const i = parsed.info
            if (i.live_status === 'is_live' || i.live_status === 'is_upcoming') {
              live = true
              void run.stop()
              return
            }
            const patch: Partial<DownloadRecord> = {}
            if (i.title) patch.title = i.title.slice(0, 500)
            if (i.channel) patch.channel = i.channel.slice(0, 200)
            if (i.duration) patch.durationSec = i.duration
            if (i.width) patch.width = i.width
            if (i.height) patch.height = i.height
            if (i.filesize_approx) patch.bytesTotal = i.filesize_approx
            this.library.update(rec.id, patch)
          }
          trackLine(task.tracker, parsed)
          task.snapshot = aggregateProgress(task.tracker)
          this.pushTasks(parsed.kind === 'info')
        },
      })
      task.run = run
      const r = await run.done
      task.run = null
      await task.cookies?.dispose()
      task.cookies = null
      if (task.stop) return { state: task.stop === 'cancel' ? ('canceled' as const) : ('paused' as const) }
      if (live) return { state: 'failed' as const, error: 'live' as const }
      if (r.spawnError) return { state: 'failed' as const, error: 'components' as const, detail: r.spawnError.slice(0, 300) }
      if (r.code === 0 && filePath) return { state: 'done' as const, filePath }
      const err = r.code === 0 ? { code: 'unknown' as const, line: 'no output file' } : classifyError(r.stderrTail)
      log.warn(`[download] ${rec.id} failed (${err.code}, exit ${r.code}): ${err.line.slice(0, 200)}`)
      const delay = BOT_RETRY_DELAYS[attempt]
      if (err.code === 'bot-check' && delay !== undefined) {
        log.info(`[download] ${rec.id} bot check, retry in ${delay / 1000}s`)
        task.snapshot = { phase: 'extract' }
        this.pushTasks(true)
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, delay)
          task.wake = () => {
            clearTimeout(t)
            resolve()
          }
        })
        task.wake = undefined
        continue
      }
      return { state: 'failed' as const, error: err.code, detail: err.line }
    }
  }

  private async finish(id: string, o: { state: 'done' | 'paused' | 'canceled' | 'failed'; error?: DownloadErrorCode; detail?: string; filePath?: string }) {
    const rec = this.library.get(id)
    if (!rec) return
    if (o.state === 'done' && o.filePath) {
      let fileSize: number | undefined
      try {
        fileSize = (await stat(o.filePath)).size
      } catch {
        fileSize = undefined
      }
      this.library.update(id, { state: 'done', filePath: o.filePath, fileSize, finishedAt: Date.now(), error: undefined, errorDetail: undefined })
      this.library.setFileExists(id, fileSize !== undefined)
      await this.library.markThumb(id)
      log.info(`[download] done ${id} (${fileSize ?? '?'} bytes, ext ${fileExt(o.filePath)})`)
      track('download_done', { quality: rec.quality })
      this.notify(rec, true)
    } else if (o.state === 'canceled') {
      await this.removeTaskFiles(rec)
      if (this.removeAfterCancel.delete(id)) {
        await this.library.remove(id)
        log.info(`[download] deleted ${id}`)
      } else {
        this.library.update(id, { state: 'canceled' })
        log.info(`[download] canceled ${id}`)
      }
    } else if (o.state === 'paused') {
      this.library.update(id, { state: 'paused' })
      log.info(`[download] paused ${id}`)
    } else {
      const error = o.error ?? 'unknown'
      this.library.update(id, { state: 'failed', error, errorDetail: o.detail || undefined })
      track('download_failed', { quality: rec.quality, code: error })
      if (suggestsComponentUpdate(error)) void this.components.check('failure')
      this.notify(rec, false)
    }
    this.pushTasks(true)
  }

  /** 取消：删除这个任务的中间文件（.part、.ytdl、.f<格式>.<扩展名>、合并前的文件、移动前的缩略图）和缩略图 */
  private async removeTaskFiles(rec: DownloadRecord) {
    const dir = rec.dir ?? this.saveDir()
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      return
    }
    let n = 0
    for (const name of names) {
      if (!isTaskFile(name, rec.videoId, rec.tag)) continue
      await rm(join(dir, name), { force: true }).catch(() => {})
      n++
    }
    await rm(join(thumbsDir(), `${rec.id}.jpg`), { force: true }).catch(() => {})
    if (n) log.info(`[download] removed ${n} partial file(s) of ${rec.id}`)
  }

  /** 下载完成或失败时发系统通知（download 9.4）：点击完成通知打开管理页并定位到这一项，不直接开始播放 */
  private notify(rec: DownloadRecord, ok: boolean) {
    if (!settings().get().download.notify || !Notification.isSupported()) return
    const r = this.library.get(rec.id) ?? rec
    const title = tr(ok ? 'downloadNotifyDone' : 'downloadNotifyFailed')
    const name = r.title || r.videoId
    const body = ok ? name : `${name}\n${tr(DOWNLOAD_ERROR_TEXT[r.error ?? 'unknown'])}`
    const n = new Notification({ title, body, silent: false })
    n.on('click', () => this.hooks.openDownloadsPage(rec.id, 'notification'))
    n.show()
  }

  // ---- 控制 ----

  control(id: string, action: DownloadControlAction) {
    const rec = this.library.get(id)
    if (!rec) return
    const task = this.active.get(id)
    switch (action) {
      case 'pause':
        if (task) this.stopTask(task, 'pause')
        else if (rec.state === 'queued') this.library.update(id, { state: 'paused' })
        break
      case 'resume':
        if (rec.state === 'paused') this.library.update(id, { state: 'queued' })
        break
      case 'cancel':
        if (task) this.stopTask(task, 'cancel')
        else if (rec.state === 'queued' || rec.state === 'paused' || rec.state === 'failed') {
          void this.removeTaskFiles(rec).then(() => {
            this.library.update(id, { state: 'canceled' })
            this.pushTasks(true)
          })
        }
        break
      case 'retry':
        if (rec.state === 'failed' || rec.state === 'canceled') this.library.update(id, { state: 'queued', error: undefined, errorDetail: undefined })
        break
      case 'delete':
        // 播放页弹层的删除：已完成的文件不在这里删（那是管理页的"删除文件"，要确认）
        if (rec.state === 'done') return
        if (task) {
          this.removeAfterCancel.add(id)
          this.stopTask(task, 'cancel')
        } else {
          void this.removeTaskFiles(rec).then(async () => {
            await this.library.remove(id)
            log.info(`[download] deleted ${id}`)
            this.pushTasks(true)
          })
        }
        break
      case 'remove':
        // 从列表中移除：只删记录和缩略图，文件保留（download 10.3）。进行中的任务要先取消
        if (isActiveState(rec.state)) return
        if (rec.state === 'failed') void this.removeTaskFiles(rec)
        void this.library.remove(id).then(() => this.pushTasks(true))
        log.info(`[download] removed record ${id}`)
        return
    }
    this.pushTasks(true)
    this.schedule()
  }

  private stopTask(task: ActiveTask, why: 'pause' | 'cancel' | 'quit') {
    task.stop = why
    task.wake?.()
    void task.run?.stop()
  }

  // ---- 已下载的文件 ----

  private doneRecord(id: unknown): DownloadRecord | null {
    if (!isRecordId(id)) return null
    const r = this.library.get(id)
    return r && r.state === 'done' && r.filePath ? r : null
  }

  private async fileOk(r: DownloadRecord) {
    try {
      const ok = (await stat(r.filePath!)).isFile()
      this.library.setFileExists(r.id, ok)
      return ok
    } catch {
      this.library.setFileExists(r.id, false)
      return false
    }
  }

  async play(id: unknown): Promise<{ ok: true } | { ok: false; error: 'not-found' | 'missing' }> {
    const r = this.doneRecord(id)
    if (!r || !MEDIA_TYPES[fileExt(r.filePath!)]) return { ok: false, error: 'not-found' }
    if (!(await this.fileOk(r))) {
      this.pushTasks(true)
      return { ok: false, error: 'missing' }
    }
    this.hooks.openLocal(r.id)
    return { ok: true }
  }

  async reveal(id: unknown) {
    const r = this.doneRecord(id)
    if (!r) return
    if (await this.fileOk(r)) shell.showItemInFolder(r.filePath!)
    else this.pushTasks(true)
  }

  /** 用系统播放器打开：只打开扩展名在白名单内的文件（download 12） */
  async openFile(id: unknown): Promise<{ ok: boolean }> {
    const r = this.doneRecord(id)
    if (!r || !OPEN_FILE_EXTS.has(fileExt(r.filePath!)) || !(await this.fileOk(r))) return { ok: false }
    const error = await shell.openPath(r.filePath!)
    if (error) log.warn(`[download] open ${r.id} failed: ${error}`)
    return { ok: !error }
  }

  /**
   * 删除文件（download 10.3）：主进程再查一次记录，只对记录里的路径调用 shell.trashItem 移到废纸篓；
   * 这个文件正在播放时先关闭本地播放页（Windows 上文件被占用时移不到回收站，11.4）。删除后记录和缩略图一起移除
   */
  async deleteFile(id: unknown): Promise<{ ok: true } | { ok: false; error: 'not-found' | 'trash-failed' }> {
    const r = this.doneRecord(id)
    if (!r) return { ok: false, error: 'not-found' }
    if (this.hooks.playingRecord() === r.id) await this.hooks.closePlayer()
    const ok = await this.trashRecord(r)
    this.pushTasks(true)
    if (!ok) return { ok: false, error: 'trash-failed' }
    log.info(`[download] deleted file of ${r.id}`)
    return { ok: true }
  }

  /**
   * 下载管理"已下载"的"全部删除"：页面传当前列表里的记录 ID（跟随搜索和筛选），逐个移到废纸篓，记录和缩略图一起移除。
   * 其中有正在播放的先关闭本地播放页（Windows 上文件被占用时移不到回收站）。移不走的保留记录，返回数量给页面提示
   */
  async deleteFiles(ids: unknown): Promise<{ deleted: number; failed: number }> {
    const list = Array.isArray(ids) ? ids.slice(0, 10_000) : []
    const recs = [...new Set(list)].map((id) => this.doneRecord(id)).filter((r): r is DownloadRecord => !!r)
    const playing = this.hooks.playingRecord()
    if (playing && recs.some((r) => r.id === playing)) await this.hooks.closePlayer()
    let deleted = 0
    let failed = 0
    for (const r of recs) {
      if (await this.trashRecord(r)) deleted++
      else failed++
    }
    log.info(`[download] deleted ${deleted} file(s)${failed ? `, ${failed} failed` : ''}`)
    this.pushTasks(true)
    return { deleted, failed }
  }

  /** 文件移到废纸篓（文件已经不在了就跳过），再删记录和缩略图；移不走时保留记录，返回 false */
  private async trashRecord(r: DownloadRecord): Promise<boolean> {
    revokeRecord(r.id)
    if (await this.fileOk(r)) {
      try {
        await shell.trashItem(r.filePath!)
      } catch (e) {
        log.warn(`[download] trash ${r.id} failed:`, (e as Error).message)
        return false
      }
    }
    await this.library.remove(r.id)
    return true
  }

  async storage(): Promise<DownloadStorage> {
    const dir = this.saveDir()
    await this.library.refreshFiles()
    const done = this.library.all().filter((r) => r.state === 'done' && this.library.fileExists(r.id))
    const home = homedir()
    const dirLabel = !IS_WIN && (dir === home || dir.startsWith(`${home}/`)) ? `~${dir.slice(home.length)}` : dir
    return {
      dirLabel,
      freeBytes: await freeSpace(dir),
      usedBytes: done.reduce((s, r) => s + (r.fileSize ?? 0), 0),
      count: done.length,
      defaultQuality: settings().get().download.quality,
      isDefaultDir: !settings().get().download.dir,
    }
  }

  async chooseDir(win: BrowserWindow | null): Promise<{ ok: true; dir: string } | { ok: false }> {
    const opts: Electron.OpenDialogOptions = {
      title: tr('downloadChooseDir'),
      defaultPath: await this.ensureDir(this.saveDir()),
      properties: ['openDirectory', 'createDirectory'],
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    const dir = r.filePaths[0]
    if (r.canceled || !dir) return { ok: false }
    if (!(await writableDir(dir))) {
      void dialog.showMessageBox({ type: 'warning', message: tr('downloadErrorDir') })
      return { ok: false }
    }
    settings().setDownloadDir(dir)
    log.info('[download] save dir changed')
    return { ok: true, dir }
  }

  /** 恢复默认保存位置：设置里的 dir 清空，之后按默认目录（第一次用到时创建）；进行中、已暂停的任务还在原目录续传 */
  resetDir() {
    if (!settings().get().download.dir) return
    settings().setDownloadDir('')
    log.info('[download] save dir reset to default')
  }

  async openDir() {
    const error = await shell.openPath(await this.ensureDir(this.saveDir()))
    if (error) log.warn(`[download] open save dir failed: ${error}`)
  }

  // ---- 本地播放（download 11）----

  async localOpen(caller: Caller, id: unknown): Promise<LocalOpenResult> {
    if (!isRecordId(id)) return { ok: false, error: 'not-found' }
    const r = this.library.get(id)
    if (!r || r.state !== 'done' || !r.filePath) return { ok: false, error: 'not-found' }
    if (!MEDIA_TYPES[fileExt(r.filePath)] || !(await this.fileOk(r))) return { ok: false, error: 'missing', title: r.title }
    const src = grantMedia(caller.wc, r.id, r.filePath)
    this.library.update(r.id, { lastPlayedAt: Date.now() })
    this.pushTasks()
    return {
      ok: true,
      id: r.id,
      videoId: r.videoId,
      title: r.title,
      channel: r.channel,
      durationSec: r.durationSec,
      kind: r.kind,
      quality: r.quality,
      width: r.width,
      height: r.height,
      fileSize: r.fileSize,
      finishedAt: r.finishedAt,
      positionSec: r.watched ? 0 : (r.positionSec ?? 0),
      cover: (await this.library.thumbDataUrl(r.id, 1280)) ?? undefined,
      theme: this.hooks.playerTheme(),
      src,
    }
  }

  /** 保存播放进度：id 必须是当前令牌绑定的记录；播放到 95% 以上记为看完，进度清零 */
  localPosition(caller: Caller, p: { id?: unknown; sec?: unknown; ended?: unknown } | undefined) {
    const id = p?.id
    const sec = p?.sec
    if (!isRecordId(id) || grantedRecord(caller.wc.id) !== id) return
    if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return
    const r = this.library.get(id)
    if (!r) return
    const watched = p?.ended === true || isWatched(sec, r.durationSec)
    this.library.update(id, { positionSec: watched ? 0 : Math.floor(sec), watched: watched || undefined, lastPlayedAt: Date.now() })
  }

  async localAction(p: { id?: unknown; action?: unknown } | undefined) {
    const id = p?.id
    const action = p?.action as LocalAction
    if (!isRecordId(id)) return
    const r = this.library.get(id)
    if (!r) return
    if (action === 'online') this.hooks.openOnline(watchUrl(r.videoId))
    else if (action === 'reveal') await this.reveal(id)
    else if (action === 'open-file') await this.openFile(id)
    else if (action === 'remove') {
      if (isActiveState(r.state)) return
      revokeRecord(id)
      await this.library.remove(id)
      this.pushTasks(true)
      if (this.hooks.playingRecord() === id) await this.hooks.closePlayer()
    }
  }

  // ---- 退出（download 7.8）----

  private runningCount() {
    return this.active.size
  }

  /**
   * before-quit：有任务进行中时先问用户，退出后会暂停，下次打开可以继续。返回 true 表示可以直接退出；
   * false 时调用方要 preventDefault，用户确认后由这里再调用 quit
   */
  readyToQuit(quit: () => void): boolean {
    if (this.quitConfirmed || !this.runningCount()) {
      this.shutdown()
      return true
    }
    void this.confirmExit().then((ok) => {
      if (ok) quit()
    })
    return false
  }

  /** app:restart 等不经过 before-quit 的退出：同样先确认，返回是否可以退出 */
  async confirmExit(): Promise<boolean> {
    if (this.quitConfirmed || !this.runningCount()) {
      this.shutdown()
      return true
    }
    this.quitDialog ??= (async () => {
      const win = this.hooks.mainWindow()
      const opts: Electron.MessageBoxOptions = {
        type: 'question',
        buttons: [tr('downloadQuitConfirm'), tr('cancel')],
        defaultId: 0,
        cancelId: 1,
        message: tr('downloadQuitMessage', { count: this.runningCount() }),
        detail: tr('downloadQuitDetail'),
      }
      const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
      if (r.response !== 0) return false
      await this.pauseAll()
      this.quitConfirmed = true
      this.shutdown()
      return true
    })().finally(() => (this.quitDialog = null))
    return this.quitDialog
  }

  /** 进行中的任务改为已暂停，结束进程（最多等 3s） */
  private async pauseAll() {
    const tasks = [...this.active.values()]
    for (const t of tasks) this.stopTask(t, 'quit')
    for (const r of this.library.all()) if (r.state === 'running' || r.state === 'queued') this.library.update(r.id, { state: 'paused' })
    await Promise.race([Promise.all(tasks.map((t) => t.run?.done)), new Promise((resolve) => setTimeout(resolve, QUIT_WAIT))])
  }

  /** 退出前：写一次下载记录，停掉定时器和防休眠 */
  shutdown() {
    for (const t of this.active.values()) this.stopTask(t, 'quit')
    for (const r of this.library.all()) if (r.state === 'running') this.library.update(r.id, { state: 'paused' })
    this.library.flushSync()
    this.components.dispose()
    if (this.blocker !== null) powerSaveBlocker.stop(this.blocker)
    this.blocker = null
  }

  componentsState(): ComponentsState {
    return this.components.state()
  }

  /** 设置"重新安装"：有任务进行中时不重新安装（正在使用的版本目录会被替换） */
  async checkComponents(force: boolean): Promise<ComponentsState> {
    if (force && this.runningCount()) return this.components.state()
    if (force) await this.components.install(true)
    else await this.components.check('user')
    return this.components.state()
  }
}

/** 目录存在、是目录、可写 */
async function writableDir(dir: string) {
  try {
    if (!(await stat(dir)).isDirectory()) return false
    await access(dir, constants.W_OK)
    return true
  } catch {
    return false
  }
}

async function freeSpace(dir: string): Promise<number | undefined> {
  try {
    const s = await statfs(dir)
    return s.bavail * s.bsize
  } catch {
    try {
      const s = await statfs(dirname(dir))
      return s.bavail * s.bsize
    } catch {
      return undefined
    }
  }
}

/**
 * 下载相关的 IPC（download 12）。index.ts 的 registerIpc() 调用，通道和角色声明在 src/shared/ipc.ts。
 * local:* 除了角色，还要求调用方 frame 是本地播放页：YouTube 播放页的角色同样是 player，调用会被拒绝
 */
export function registerDownloadIpc(svc: DownloadService, hooks: DownloadHooks) {
  const fromLocalPlayer = (caller: Caller, channel: string) => {
    if (caller.localPage === LOCAL_PLAYER_URL) return true
    log.warn(`[ipc] rejected ${channel} from wc#${caller.wc.id}: not local player page`)
    return false
  }
  onInvoke('download:components', async () => {
    await svc.ready
    // 还没装组件时先向上游查一次版本和体积，弹层显示首次要下载多少
    svc.components.prefetch()
    return svc.componentsState()
  })
  onInvoke('download:install-components', async () => ({ ok: await svc.components.install(false) }))
  onInvoke('download:check-components', (p) => svc.checkComponents(!!(p && typeof p === 'object' && p.force === true)))
  onInvoke('download:open-component-dir', async (p) => {
    const name = p?.name
    if (name === 'yt-dlp' || name === 'ffmpeg') await svc.components.openDir(name)
  })
  onInvoke('download:import-component', async (p, caller) => {
    const name = p?.name
    if (name !== 'yt-dlp' && name !== 'ffmpeg') return { ok: false }
    return svc.components.importLocal(name, caller.host)
  })
  onInvoke('download:open-component-page', async (p) => {
    const name = p?.name
    if (name === 'yt-dlp' || name === 'ffmpeg') svc.components.openManualPage(name)
  })
  onInvoke('download:probe', (p) => svc.probe(p?.url))
  onInvoke('download:start', (p) => svc.start(p))
  onInvoke('download:list', async () => {
    await svc.library.refreshFiles()
    return svc.tasks()
  })
  onInvoke('download:control', (p) => {
    const action = p?.action
    if (!isRecordId(p?.id) || !['pause', 'resume', 'cancel', 'retry', 'remove', 'delete'].includes(String(action))) return
    svc.control(p.id, action as DownloadControlAction)
  })
  onInvoke('download:reveal', (p) => svc.reveal(p?.id))
  onInvoke('download:open-file', (p) => svc.openFile(p?.id))
  onInvoke('download:choose-dir', (_p, { host }) => svc.chooseDir(host))
  onInvoke('download:open-dir', () => svc.openDir())
  onInvoke('download:reset-dir', () => svc.resetDir())
  onInvoke('download:play', (p) => svc.play(p?.id))
  onInvoke('download:thumb', (p) => (isRecordId(p?.id) ? svc.library.thumbDataUrl(p.id) : null))
  onInvoke('download:delete-file', (p) => svc.deleteFile(p?.id))
  onInvoke('download:delete-files', (p) => svc.deleteFiles(p?.ids))
  onInvoke('download:storage', () => svc.storage())
  onSend('download:open-page', (p, { role }) => {
    const focus = isRecordId(p?.focus) ? p.focus : undefined
    const entries: DownloadsPageEntry[] = ['bubble', 'player', 'offline', 'settings', 'shortcut', 'notification']
    const entry = entries.includes(p?.entry as DownloadsPageEntry) ? (p!.entry as DownloadsPageEntry) : role === 'player' ? 'player' : 'bubble'
    hooks.openDownloadsPage(focus, entry)
  })
  onInvoke('local:open', async (p, caller) => {
    if (!fromLocalPlayer(caller, 'local:open')) throw new Error('forbidden')
    return svc.localOpen(caller, p?.id)
  })
  onSend('local:position', (p, caller) => {
    if (fromLocalPlayer(caller, 'local:position')) svc.localPosition(caller, p)
  })
  onSend('local:action', (p, caller) => {
    if (fromLocalPlayer(caller, 'local:action')) void svc.localAction(p)
  })
}

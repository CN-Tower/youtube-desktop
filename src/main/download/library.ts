import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, nativeImage } from 'electron'
import { DOWNLOADS_FILE_VERSION, parseDownloadsFile, pruneRecords, type DownloadRecord } from '../../shared/download'
import { log } from '../log'

/** 1s 内的多次修改合并成一次写入（download 8） */
const SAVE_DELAY = 1000
/** 文件是否还在：最多 16 个并发 stat（download 10.4） */
const STAT_CONCURRENCY = 16
/** 管理页缩略图：宽 480px、JPEG 质量 80 */
const THUMB_WIDTH = 480
const THUMB_QUALITY = 80

const dataFile = () => join(app.getPath('userData'), 'downloads.json')
export const thumbsDir = () => join(app.getPath('userData'), 'downloads', 'thumbs')
const thumbFile = (id: string) => join(thumbsDir(), `${id}.jpg`)
const thumbCache = (id: string) => join(thumbsDir(), `${id}-${THUMB_WIDTH}.jpg`)

/**
 * 下载记录（download 8、10.4）：单独存在 userData/downloads.json，不放进 electron-store 的 config.json
 * （已完成的记录会越积越多，播放进度每 5s 更新一次）。
 * 文件结构是 { version: 1, records: [...] }，新的在前；读出后逐条校验，非法的记录丢掉并写日志。
 * 写入先写临时文件再改名，退出前同步写一次。
 */
export class Library {
  private records: DownloadRecord[] = []
  private timer: NodeJS.Timeout | null = null
  private dirty = false
  /** 已完成的记录：文件是否还在（只在内存里） */
  private exists = new Map<string, boolean>()
  private hasThumb = new Map<string, boolean>()

  load() {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(dataFile(), 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log.warn('[download] downloads.json unreadable, starting empty:', (e as Error).message)
      raw = undefined
    }
    const { records, dropped } = parseDownloadsFile(raw)
    if (dropped) log.warn(`[download] dropped ${dropped} invalid record(s) from downloads.json`)
    this.records = records
    // 上次退出时还在进行中的记录已经改成已暂停（normalizeRecord），写回一次
    if (records.length || dropped) this.save()
    log.info(`[download] loaded ${records.length} record(s)`)
  }

  all(): readonly DownloadRecord[] {
    return this.records
  }

  get(id: string): DownloadRecord | undefined {
    return this.records.find((r) => r.id === id)
  }

  add(r: DownloadRecord) {
    this.records.unshift(r)
    this.records = pruneRecords(this.records)
    this.save()
  }

  update(id: string, patch: Partial<DownloadRecord>) {
    const r = this.get(id)
    if (!r) return
    Object.assign(r, patch)
    for (const k of Object.keys(patch) as (keyof DownloadRecord)[]) if (patch[k] === undefined) delete r[k]
    if (patch.state === 'failed' || patch.state === 'canceled') this.records = pruneRecords(this.records)
    this.save()
  }

  /** 删除记录和缩略图缓存（文件本身由调用方处理） */
  async remove(id: string) {
    this.records = this.records.filter((r) => r.id !== id)
    this.exists.delete(id)
    this.hasThumb.delete(id)
    this.save()
    await Promise.all([rm(thumbFile(id), { force: true }), rm(thumbCache(id), { force: true })]).catch(() => {})
  }

  fileExists(id: string): boolean | undefined {
    return this.exists.get(id)
  }

  thumbExists(id: string): boolean {
    return this.hasThumb.get(id) ?? false
  }

  setFileExists(id: string, v: boolean) {
    this.exists.set(id, v)
  }

  /** 已完成的记录逐个 stat：页面加载时、主窗口重新获得焦点时调用。返回是否有变化 */
  async refreshFiles(): Promise<boolean> {
    const done = this.records.filter((r) => r.state === 'done' && r.filePath)
    let changed = false
    let i = 0
    const worker = async () => {
      while (i < done.length) {
        const r = done[i++]
        let ok = false
        try {
          ok = (await stat(r.filePath!)).isFile()
        } catch {
          ok = false
        }
        let thumb = false
        try {
          thumb = (await stat(thumbFile(r.id))).isFile()
        } catch {
          thumb = false
        }
        if (this.exists.get(r.id) !== ok || this.hasThumb.get(r.id) !== thumb) changed = true
        this.exists.set(r.id, ok)
        this.hasThumb.set(r.id, thumb)
      }
    }
    await Promise.all(Array.from({ length: Math.min(STAT_CONCURRENCY, done.length) }, worker))
    return changed
  }

  /** 原始缩略图（yt-dlp 写到 userData/downloads/thumbs/<记录 ID>.jpg） */
  async markThumb(id: string) {
    try {
      this.hasThumb.set(id, (await stat(thumbFile(id))).isFile())
    } catch {
      this.hasThumb.set(id, false)
    }
  }

  /**
   * 管理页缩略图（download 10.4）：用 nativeImage 缩到宽 480px、JPEG 质量 80，缓存为 <记录 ID>-480.jpg，返回 data URL。
   * 本地页面的 CSP 只放行 data: 图片。没有缩略图时返回 null。
   */
  async thumbDataUrl(id: string, width = THUMB_WIDTH): Promise<string | null> {
    if (!this.get(id)) return null
    try {
      const cached = await readFile(thumbCache(id))
      return `data:image/jpeg;base64,${cached.toString('base64')}`
    } catch {
      // 还没有缓存
    }
    try {
      const img = nativeImage.createFromPath(thumbFile(id))
      if (img.isEmpty()) return null
      const size = img.getSize()
      const out = size.width > width ? img.resize({ width, quality: 'good' }) : img
      const jpeg = out.toJPEG(THUMB_QUALITY)
      await mkdir(thumbsDir(), { recursive: true })
      await writeFile(thumbCache(id), jpeg).catch(() => {})
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`
    } catch (e) {
      log.warn(`[download] thumbnail ${id} failed:`, (e as Error).message)
      return null
    }
  }

  save() {
    this.dirty = true
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.write()
    }, SAVE_DELAY)
  }

  private content() {
    return JSON.stringify({ version: DOWNLOADS_FILE_VERSION, records: this.records })
  }

  private async write() {
    if (!this.dirty) return
    this.dirty = false
    const file = dataFile()
    try {
      await writeFile(`${file}.tmp`, this.content())
      await rename(`${file}.tmp`, file)
    } catch (e) {
      log.warn('[download] save downloads.json failed:', (e as Error).message)
    }
  }

  /** 退出前同步写一次 */
  flushSync() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.dirty) return
    this.dirty = false
    const file = dataFile()
    try {
      writeFileSync(`${file}.tmp`, this.content())
      renameSync(`${file}.tmp`, file)
    } catch (e) {
      log.warn('[download] save downloads.json failed:', (e as Error).message)
    }
  }
}

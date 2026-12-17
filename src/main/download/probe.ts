import { buildProbeArgs, classifyError, probeSummary, type CommonArgsOptions, type ProbeResult } from '../../shared/download'
import { log } from '../log'
import { ProcessRun } from './runner'

/** 探测超时（download 7.8） */
const PROBE_TIMEOUT = 60_000
/** 同一个视频的探测结果缓存 10 分钟 */
const CACHE_TTL = 10 * 60_000
/** 机器人验证是间歇出现的（2026-12-17 实测，同一出口连续请求约一半被要求验证），隔几秒再试一次 */
const BOT_RETRY_DELAY = 4000

interface CacheEntry {
  at: number
  result: Promise<ProbeResult>
}

/**
 * yt-dlp -J 读取视频信息（download 5.1）：标题、时长、直播状态、各画质是否可用和大约体积。
 * 不阻塞下载：弹层先显示全部画质，探测结果回来后再置灰不可用的画质、补上体积。
 */
export class Prober {
  private cache = new Map<string, CacheEntry>()

  constructor(private readonly options: () => Promise<{ ytdlp: string; common: CommonArgsOptions } | null>) {}

  /** 缓存里的结果（只取已经完成且成功的），用来估算磁盘空间 */
  async cached(videoId: string): Promise<Extract<ProbeResult, { ok: true }> | null> {
    const e = this.cache.get(videoId)
    if (!e || Date.now() - e.at > CACHE_TTL) return null
    const r = await Promise.race([e.result, Promise.resolve(null)])
    return r && r.ok ? r : null
  }

  probe(videoId: string, url: string): Promise<ProbeResult> {
    const hit = this.cache.get(videoId)
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.result
    const result = this.run(videoId, url)
    const entry = { at: Date.now(), result }
    this.cache.set(videoId, entry)
    // 失败的结果不缓存，下次打开弹层重新探测
    void result.then((r) => {
      if (!r.ok && this.cache.get(videoId) === entry) this.cache.delete(videoId)
    })
    for (const [k, v] of this.cache) if (Date.now() - v.at > CACHE_TTL) this.cache.delete(k)
    return result
  }

  private async run(videoId: string, url: string, attempt = 1): Promise<ProbeResult> {
    const opts = await this.options()
    if (!opts) return { ok: false, error: 'components' }
    const started = Date.now()
    const run = new ProcessRun(opts.ytdlp, buildProbeArgs({ ...opts.common, url }), { collectStdout: true, timeout: PROBE_TIMEOUT })
    const r = await run.done
    if (r.spawnError) {
      log.warn(`[download] probe ${videoId} spawn failed: ${r.spawnError}`)
      return { ok: false, error: 'js-runtime' }
    }
    if (r.timedOut) {
      log.warn(`[download] probe ${videoId} timed out`)
      return { ok: false, error: 'network' }
    }
    if (r.code === 0) {
      try {
        const summary = probeSummary(JSON.parse(run.stdoutText()))
        if (summary) {
          log.info(`[download] probe ${videoId} ok in ${Date.now() - started}ms${summary.live ? ' (live)' : ''}`)
          return summary.live ? { ok: false, error: 'live' } : summary
        }
      } catch {
        // 落到下面按未知错误处理
      }
      log.warn(`[download] probe ${videoId}: unexpected output`)
      return { ok: false, error: 'unknown' }
    }
    const err = classifyError(r.stderrTail)
    log.warn(`[download] probe ${videoId} failed (${err.code}, attempt ${attempt}): ${err.line.slice(0, 200)}`)
    if (err.code === 'bot-check' && attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, BOT_RETRY_DELAY))
      return this.run(videoId, url, attempt + 1)
    }
    return { ok: false, error: err.code }
  }
}

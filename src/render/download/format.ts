import { qualityLabel, type DownloadTask } from '../../shared/download'
import { DOWNLOAD_ERROR_TEXT, DOWNLOAD_PHASE_TEXT, DOWNLOAD_STATE_TEXT, qualityText } from '../../shared/download-text'
import type { DownloadQuality } from '../../shared/download'
import { t } from '../shared/i18n'

/** 字节数：320 MB、1.2 GB、9 MB；小于 1 MB 显示 KB */
export function formatBytes(n?: number): string {
  if (n === undefined || !Number.isFinite(n) || n < 0) return ''
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1)} GB`
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`
  if (n >= 1024) return `${Math.round(n / 1024)} KB`
  return `${Math.round(n)} B`
}

export function formatSpeed(bps?: number): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return ''
  if (bps >= 1024 ** 2) return `${(bps / 1024 ** 2).toFixed(1)} MB/s`
  return `${Math.round(bps / 1024)} KB/s`
}

/** 剩余时间：剩余 30 秒 / 剩余 3 分钟 / 剩余 1 小时 */
export function formatEta(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return ''
  if (sec < 60) return t('downloadEtaSeconds', { n: Math.max(1, Math.round(sec)) })
  if (sec < 3600) return t('downloadEtaMinutes', { n: Math.round(sec / 60) })
  return t('downloadEtaHours', { n: Math.round(sec / 3600) })
}

/** 时长：4:05、12:34、1:02:03 */
export function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return ''
  const s = Math.floor(sec % 60)
  const m = Math.floor(sec / 60) % 60
  const h = Math.floor(sec / 3600)
  const pad = (v: number) => String(v).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** 下载时间：今天下载 / 昨天下载 / 3 天前下载 / 2026-12-01 下载 */
export function formatDownloadedAt(ts?: number, now = Date.now()): string {
  if (!ts) return ''
  const day = (v: number) => {
    const d = new Date(v)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const diff = Math.round((day(now) - day(ts)) / 86_400_000)
  if (diff <= 0) return t('downloadedToday')
  if (diff === 1) return t('downloadedYesterday')
  if (diff < 30) return t('downloadedDaysAgo', { n: diff })
  const d = new Date(ts)
  return t('downloadedOn', { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
}

/** 画质单选列表和状态行里的画质名 */
export function qualityName(q: DownloadQuality): string {
  const v = qualityText(q)
  return 'key' in v ? t(v.key) : v.text
}

/** 任务的画质标签：完成后按实际宽高（4K、1080p…），之前按选的画质 */
export function taskQuality(task: DownloadTask): string {
  if (task.state === 'done') return qualityLabel(task) || qualityName(task.quality)
  return qualityName(task.quality)
}

export function errorText(task: Pick<DownloadTask, 'error'>): string {
  return t(DOWNLOAD_ERROR_TEXT[task.error ?? 'unknown'])
}

/**
 * 列表里的状态行（download 9.2）：
 * 1080p · 下载视频 45% · 3.2 MB/s · 剩余 1 分钟 / 1080p · 已完成 · 320 MB / 720p · 失败：网络连接失败，检查代理设置
 */
export function taskStatus(task: DownloadTask): string {
  const parts = [taskQuality(task)]
  if (task.state === 'running') {
    const phase = t(DOWNLOAD_PHASE_TEXT[task.phase ?? 'extract'])
    const pct = task.progress !== undefined && task.phase !== 'post' && task.phase !== 'extract' ? ` ${Math.floor(task.progress * 100)}%` : ''
    parts.push(`${phase}${pct}`)
    const speed = formatSpeed(task.speed)
    if (speed) parts.push(speed)
    const eta = formatEta(task.eta)
    if (eta) parts.push(eta)
  } else if (task.state === 'failed') {
    parts.push(t('downloadFailedWith', { reason: errorText(task) }))
  } else if (task.state === 'done') {
    if (task.fileExists === false) parts.push(t('downloadFileMissing'))
    else {
      parts.push(t(DOWNLOAD_STATE_TEXT.done))
      const size = formatBytes(task.fileSize)
      if (size) parts.push(size)
    }
  } else {
    parts.push(t(DOWNLOAD_STATE_TEXT[task.state]))
  }
  return parts.filter(Boolean).join(' · ')
}

/** 进行中的任务没有本地缩略图，在 YouTube 页面上按视频 ID 拼 i.ytimg.com 的地址（download 8） */
export function remoteThumb(videoId: string) {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
}

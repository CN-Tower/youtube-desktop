/**
 * 下载功能的文案 key（specs/2026-12-17-download-videos.md 9.5）：错误码、画质、阶段对应的词表 key，主进程（系统通知）和页面共用。
 * 文案在 src/shared/i18n/*.json，key 用 download 前缀。
 */
import type { DownloadErrorCode, DownloadPhase, DownloadQuality, DownloadState } from './download'
import type { MessageKey } from './i18n'

/** 错误码 → 界面提示（download 7.7） */
export const DOWNLOAD_ERROR_TEXT: Record<DownloadErrorCode | 'invalid' | 'low-space', MessageKey> = {
  'bot-check': 'downloadErrorBotCheck',
  'login-required': 'downloadErrorLoginRequired',
  unavailable: 'downloadErrorUnavailable',
  live: 'downloadErrorLive',
  drm: 'downloadErrorDrm',
  'http-403': 'downloadErrorNeedsUpdate',
  extractor: 'downloadErrorNeedsUpdate',
  'js-runtime': 'downloadErrorRuntime',
  network: 'downloadErrorNetwork',
  disk: 'downloadErrorDisk',
  ffmpeg: 'downloadErrorFfmpeg',
  dir: 'downloadErrorDir',
  components: 'downloadErrorComponents',
  unknown: 'downloadErrorUnknown',
  invalid: 'downloadErrorInvalid',
  'low-space': 'downloadLowSpace',
}

/** 画质单选列表的文案（download 7.3）；分辨率档位直接显示 "1080p" */
export function qualityText(q: DownloadQuality): { key: MessageKey } | { text: string } {
  if (q === 'best') return { key: 'downloadQualityBest' }
  if (q === 'audio-m4a') return { key: 'downloadQualityM4a' }
  if (q === 'audio-mp3') return { key: 'downloadQualityMp3' }
  return { text: `${q}p` }
}

export const DOWNLOAD_PHASE_TEXT: Record<DownloadPhase, MessageKey> = {
  extract: 'downloadPhaseExtract',
  video: 'downloadPhaseVideo',
  audio: 'downloadPhaseAudio',
  post: 'downloadPhasePost',
}

export const DOWNLOAD_STATE_TEXT: Record<DownloadState, MessageKey> = {
  queued: 'downloadStateQueued',
  running: 'downloadStateRunning',
  paused: 'downloadStatePaused',
  done: 'downloadStateDone',
  failed: 'downloadStateFailed',
  canceled: 'downloadStateCanceled',
}

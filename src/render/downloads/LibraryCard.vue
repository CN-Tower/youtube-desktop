<script setup lang="ts">
import { computed } from 'vue'
import { qualityLabel, type DownloadTask } from '../../shared/download'
import { formatBytes, formatDownloadedAt, formatDuration } from '../download/format'
import Icon from '../download/Icon.vue'
import Thumb from '../download/Thumb.vue'
import { ICONS } from '../shared/icons'
import { t } from '../shared/i18n'

/**
 * 管理页"已下载"网格里的一张卡片（download 10.3）：缩略图左下角画质、右下角时长，底部红线是播放进度，
 * 看完的显示"已看完"；文件不在了时卡片变灰，按钮换成"重新下载"。
 * 点击、Enter 播放，Delete 删除，由父组件处理（父组件统一管菜单和确认框）。
 */
const props = defineProps<{ task: DownloadTask; flash: boolean; busy: boolean; message: string; lowSpace: boolean }>()
const emit = defineEmits<{
  play: []
  menu: [anchor: HTMLElement]
  delete: []
  redownload: [force: boolean]
}>()

const missing = computed(() => props.task.fileExists === false)
const quality = computed(() => qualityLabel(props.task))
const duration = computed(() => formatDuration(props.task.durationSec))
/** 播放进度：有保存的进度且没看完时显示 */
const watchedRatio = computed(() => {
  const { positionSec, durationSec, watched } = props.task
  if (watched || !positionSec || !durationSec) return 0
  return Math.min(1, positionSec / durationSec)
})
const meta = computed(() => [props.task.channel, missing.value ? '' : formatBytes(props.task.fileSize)].filter(Boolean).join(' · '))
const downloadedAt = computed(() => formatDownloadedAt(props.task.finishedAt ?? props.task.createdAt))

function onKey(e: KeyboardEvent) {
  if (e.target !== e.currentTarget) return
  if (e.key === 'Enter') {
    e.preventDefault()
    if (!missing.value) emit('play')
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    // macOS 键盘上的 delete 键是 Backspace
    e.preventDefault()
    if (!missing.value) emit('delete')
  }
}
</script>

<template>
  <div
    class="card"
    :class="{ missing, flash }"
    :data-id="task.id"
    tabindex="0"
    role="button"
    :aria-label="task.title || task.videoId"
    @click="!missing && emit('play')"
    @keydown="onKey"
  >
    <Thumb :task="task" :remote="false" large>
      <span v-if="quality" class="badge badge-quality">{{ quality }}</span>
      <span v-if="duration" class="badge badge-duration">{{ duration }}</span>
      <span v-if="task.watched && !missing" class="badge badge-watched">{{ t('downloadsWatched') }}</span>
      <span v-if="missing" class="missing-text">{{ t('downloadFileMissing') }}</span>
      <span v-if="watchedRatio > 0 && !missing" class="watch-line" aria-hidden="true">
        <i :style="{ width: `${watchedRatio * 100}%` }"></i>
      </span>
    </Thumb>
    <div class="card-body">
      <div class="card-text">
        <div class="card-title" :title="task.title || task.videoId">{{ task.title || task.videoId }}</div>
        <div v-if="meta" class="card-meta" :title="meta">{{ meta }}</div>
        <div v-if="!missing" class="card-date">{{ downloadedAt }}</div>
        <div v-else class="card-actions">
          <button type="button" class="btn" :disabled="busy" @click.stop="emit('redownload', lowSpace)">
            {{ lowSpace ? t('downloadsDownloadAnyway') : t('downloadsRedownload') }}
          </button>
        </div>
        <p v-if="message" class="card-message" role="status">{{ message }}</p>
      </div>
      <button
        type="button"
        class="icon-btn card-more"
        :title="t('downloadsMore')"
        :aria-label="t('downloadsMore')"
        aria-haspopup="menu"
        @click.stop="emit('menu', $event.currentTarget as HTMLElement)"
        @keydown.stop
      >
        <Icon :d="ICONS.more" />
      </button>
    </div>
  </div>
</template>

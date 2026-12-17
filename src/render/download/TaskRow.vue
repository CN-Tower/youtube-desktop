<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DownloadControlAction, DownloadTask } from '../../shared/download'
import { ICONS } from '../shared/icons'
import { t } from '../shared/i18n'
import { jsb } from '../shared/jsb'
import { taskStatus } from './format'
import Icon from './Icon.vue'
import Thumb from './Thumb.vue'

/**
 * 一个下载任务（download 9.2）：缩略图、标题、状态行、进度条和操作按钮。下载列表和管理页的"下载中"共用。
 * - 进行中：暂停、取消；已暂停：继续、取消；失败：重试、从列表移除；
 * - 已完成：播放、在文件夹中显示；文件已移动或删除时换成"全部下载"（到管理页处理）。
 */
const props = defineProps<{ task: DownloadTask; remoteThumb: boolean; flash?: boolean; showOpenAll?: boolean }>()
const emit = defineEmits<{ openAll: [id: string] }>()

const expanded = ref(false)
const status = computed(() => taskStatus(props.task))
const progress = computed(() => props.task.progress)
const running = computed(() => props.task.state === 'running')
const indeterminate = computed(() => running.value && (props.task.progress === undefined || props.task.phase === 'extract'))

function control(action: DownloadControlAction) {
  void jsb.invoke('download:control', { id: props.task.id, action })
}
function play() {
  void jsb.invoke('download:play', { id: props.task.id })
}
function reveal() {
  void jsb.invoke('download:reveal', { id: props.task.id })
}
</script>

<template>
  <div class="task" :class="{ flash }" :data-id="task.id">
    <Thumb :task="task" :remote="remoteThumb" />
    <div class="task-main">
      <div class="task-title" :title="task.title || task.videoId">{{ task.title || task.videoId }}</div>
      <div class="task-status" :class="{ error: task.state === 'failed' }" :title="status">{{ status }}</div>
      <div v-if="task.state === 'running' || task.state === 'paused' || task.state === 'queued'" class="bar" :class="{ indeterminate, paused: task.state !== 'running' }">
        <i :style="{ width: `${Math.round((progress ?? 0) * 100)}%` }"></i>
      </div>
      <p v-if="task.state === 'failed' && task.error === 'unknown' && task.errorDetail && expanded" class="task-detail">{{ task.errorDetail }}</p>
    </div>
    <div class="task-actions">
      <template v-if="task.state === 'running' || task.state === 'queued'">
        <button type="button" class="icon-btn" :title="t('downloadPause')" :aria-label="t('downloadPause')" @click="control('pause')">
          <Icon :d="ICONS.pause" />
        </button>
        <button type="button" class="icon-btn" :title="t('cancel')" :aria-label="t('cancel')" @click="control('cancel')">
          <Icon :d="ICONS.close" />
        </button>
      </template>
      <template v-else-if="task.state === 'paused'">
        <button type="button" class="icon-btn" :title="t('downloadResume')" :aria-label="t('downloadResume')" @click="control('resume')">
          <Icon :d="ICONS.play" />
        </button>
        <button type="button" class="icon-btn" :title="t('cancel')" :aria-label="t('cancel')" @click="control('cancel')">
          <Icon :d="ICONS.close" />
        </button>
      </template>
      <template v-else-if="task.state === 'failed' || task.state === 'canceled'">
        <button
          v-if="task.state === 'failed' && task.error === 'unknown' && task.errorDetail"
          type="button"
          class="icon-btn"
          :title="t('downloadShowError')"
          :aria-label="t('downloadShowError')"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <Icon :d="ICONS.more" />
        </button>
        <button type="button" class="icon-btn" :title="t('downloadRetry')" :aria-label="t('downloadRetry')" @click="control('retry')">
          <Icon :d="ICONS.reload" />
        </button>
        <button type="button" class="icon-btn" :title="t('downloadRemove')" :aria-label="t('downloadRemove')" @click="control('remove')">
          <Icon :d="ICONS.close" />
        </button>
      </template>
      <template v-else-if="task.state === 'done' && task.fileExists !== false">
        <button type="button" class="icon-btn" :title="t('downloadPlay')" :aria-label="t('downloadPlay')" @click="play()">
          <Icon :d="ICONS.play" />
        </button>
        <button type="button" class="icon-btn" :title="t('downloadReveal')" :aria-label="t('downloadReveal')" @click="reveal()">
          <Icon :d="ICONS.folder" />
        </button>
      </template>
      <button v-else-if="showOpenAll" type="button" class="btn" @click="emit('openAll', task.id)">{{ t('downloadAll') }}</button>
    </div>
  </div>
</template>

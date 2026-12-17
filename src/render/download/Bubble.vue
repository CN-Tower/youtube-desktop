<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../shared/i18n'
import { jsb } from '../shared/jsb'
import TaskRow from './TaskRow.vue'
import { isActive, useTasks } from './store'

/**
 * 主界面的下载列表（specs/download-videos.md 9.2，类似浏览器的下载气泡）：进行中的任务和最近 5 条已完成的任务，
 * 完整列表在管理页。删除文件、从列表中移除已完成的只放在管理页。
 */
const props = defineProps<{ onClose(): void }>()

const RECENT_DONE = 5
const tasks = useTasks()
/** YouTube 页面上进行中的任务用 i.ytimg.com 的缩略图；本地页面（启动页、错误页）的 CSP 只放行 data: 图片 */
const remote = location.protocol === 'https:'

const active = computed(() => tasks.value.filter((x) => isActive(x) || x.state === 'failed'))
const done = computed(() =>
  tasks.value
    .filter((x) => x.state === 'done')
    .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt))
    .slice(0, RECENT_DONE),
)
const doneCount = computed(() => tasks.value.filter((x) => x.state === 'done').length)

function openAll(focus?: string) {
  jsb.send('download:open-page', { focus, entry: 'bubble' })
  props.onClose()
}
</script>

<template>
  <div class="pop wide" role="dialog" :aria-label="t('downloads')">
    <header class="pop-head">
      <div class="pop-head-text">
        <div class="pop-title">{{ t('downloads') }}</div>
      </div>
      <button type="button" class="link" @click="openAll()">{{ t('downloadAll') }}</button>
    </header>
    <section class="pop-body list">
      <TaskRow v-for="task in active" :key="task.id" :task="task" :remote-thumb="remote" />
      <TaskRow v-for="task in done" :key="task.id" :task="task" :remote-thumb="remote" show-open-all @open-all="openAll" />
      <p v-if="!active.length && !done.length" class="empty">{{ t('downloadsEmptyShort') }}</p>
    </section>
    <footer v-if="doneCount > RECENT_DONE" class="pop-bottom">
      <button type="button" class="link" @click="openAll()">{{ t('downloadViewAll', { count: doneCount }) }}</button>
    </footer>
  </div>
</template>

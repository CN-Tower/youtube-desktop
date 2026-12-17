<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { DownloadTask } from '../../shared/download'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { remoteThumb } from './format'
import Icon from './Icon.vue'

/**
 * 任务缩略图（download 8、10.4）：
 * - YouTube 页面上，进行中的任务按视频 ID 拼 i.ytimg.com 的地址；
 * - 已完成的任务，以及本地页面上（CSP 只放行 data: 图片）用 download:thumb 返回的本地缩略图，
 *   IntersectionObserver 只请求可见的，结果缓存在内存里；没有缩略图时显示占位图标。
 */
const props = defineProps<{ task: DownloadTask; remote: boolean; large?: boolean }>()

const cache = thumbCache
const el = ref<HTMLElement | null>(null)
const local = ref<string | null>(cache.get(props.task.id) ?? null)
const visible = ref(false)
const failed = ref(false)
const useLocal = computed(() => !props.remote || props.task.state === 'done')
const src = computed(() => {
  if (failed.value) return null
  if (useLocal.value) return local.value
  return remoteThumb(props.task.videoId)
})
const missing = computed(() => props.task.state === 'done' && props.task.fileExists === false)

let observer: IntersectionObserver | null = null
function load() {
  if (!useLocal.value || !visible.value || local.value || !props.task.hasThumb || !canInvokeThumb()) return
  void jsb
    .invoke('download:thumb', { id: props.task.id })
    .then((url) => {
      if (!url) return
      cache.set(props.task.id, url)
      local.value = url
    })
    .catch(() => {})
}
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      visible.value = true
      load()
      observer?.disconnect()
    }
  })
  if (el.value) observer.observe(el.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(
  () => [props.task.hasThumb, props.task.state],
  () => load(),
)
</script>

<script lang="ts">
/** 页面内存里的缩略图缓存（data URL） */
const thumbCache = new Map<string, string>()
/** download:thumb 只开放给主页面（管理页、下载列表），播放页的弹层不用本地缩略图。模块加载时 jsb 还没装上，用到时再判断 */
const canInvokeThumb = () => jsb.role === 'main'
</script>

<template>
  <div ref="el" class="thumb" :class="{ missing, large }">
    <img v-if="src" :src="src" alt="" draggable="false" loading="lazy" @error="failed = true" />
    <Icon v-else :d="task.kind === 'audio' ? ICONS.music : ICONS.download" :size="large ? 36 : 22" />
    <slot />
  </div>
</template>

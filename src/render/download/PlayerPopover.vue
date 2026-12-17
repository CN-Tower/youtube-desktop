<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { DownloadQuality, DownloadStorage, DownloadTask, ProbeResult } from '../../shared/download'
import { DOWNLOAD_QUALITIES, isAudioQuality, VIDEO_TIERS } from '../../shared/download'
import { DOWNLOAD_ERROR_TEXT } from '../../shared/download-text'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { formatBytes, qualityName, taskQuality, taskStatus } from './format'
import Icon from './Icon.vue'
import { isActive, refreshComponents, useComponents, useTasks } from './store'

/**
 * 播放页的画质弹层（specs/download-videos.md 9.1）。下载动作只由这里的按钮点击触发（隔离世界），
 * 不经过主世界的 postMessage，页面脚本没有办法触发下载。
 * 探测不阻塞下载：打开时立即显示所有画质，探测结果回来后再把不可用的画质置灰、补上体积；不等探测完成也可以直接下载。
 */
const props = defineProps<{
  /** 打开弹层时的页面地址和标题（主进程会用 downloadTarget 重新判断） */
  url: string
  videoId: string
  pageTitle: string
  onClose(): void
  onStarted(): void
}>()

const components = useComponents()
const tasks = useTasks()
const probe = ref<ProbeResult | null>(null)
const probing = ref(false)
const storage = ref<DownloadStorage | null>(null)
const quality = ref<DownloadQuality>('1080')
const busy = ref(false)
const error = ref('')
const lowSpace = ref<{ free?: number; need?: number } | null>(null)
/** 已经下载过时点了"再次下载"：显示画质列表 */
const again = ref(false)

const status = computed(() => components.value?.status)
const info = computed(() => (probe.value?.ok ? probe.value : null))
const blocked = computed(() => {
  const p = probe.value
  // 直播中、未开播、需要登录、不可用：显示原因，不能下载；其它探测失败（网络、机器人验证）仍可以直接下载
  if (p && !p.ok && (p.error === 'live' || p.error === 'login-required' || p.error === 'unavailable' || p.error === 'drm')) return p.error
  return null
})
const title = computed(() => info.value?.title || props.pageTitle)
const mine = computed(() => tasks.value.filter((x) => x.videoId === props.videoId))
const activeTask = computed<DownloadTask | undefined>(() => mine.value.find(isActive))
const doneTask = computed<DownloadTask | undefined>(() => mine.value.find((x) => x.state === 'done' && x.fileExists !== false))

function available(q: DownloadQuality) {
  const i = info.value
  return !i || i.qualities[q]?.available !== false
}
function sizeText(q: DownloadQuality) {
  if (probing.value && !info.value) return t('downloadProbing')
  const size = info.value?.qualities[q]?.size
  return size ? t('downloadAbout', { size: formatBytes(size) }) : ''
}
function label(q: DownloadQuality) {
  if (q === 'best' && info.value?.maxHeight) return `${qualityName(q)}（${info.value.maxHeight >= 2160 ? '4K' : `${info.value.maxHeight}p`}）`
  return qualityName(q)
}
/** 1440p 及以上是 VP9 / AV1 封装在 MP4 里，部分系统播放器放不了（download 7.3）；在客户端里播放不受影响 */
const codecHint = computed(() => {
  const q = quality.value
  if (isAudioQuality(q)) return false
  if (q === 'best') return (info.value?.maxHeight ?? 2160) > 1080
  return Number(q) > 1080
})

onMounted(() => {
  refreshComponents()
  // 播放页拿不到 settings:get，默认画质和保存位置一起从 download:storage 读
  void jsb
    .invoke('download:storage')
    .then((v) => {
      storage.value = v
      if (!picked) quality.value = v.defaultQuality
    })
    .catch(() => {})
})
/** 用户已经手动选过画质（或探测结果改过默认选中），默认画质读回来时不覆盖 */
let picked = false
watch(quality, () => (picked = true), { flush: 'sync' })

// 组件就绪后再探测：没有组件时 yt-dlp 也跑不起来
watch(
  status,
  (s) => {
    if (s === 'ready' && !probe.value && !probing.value) startProbe()
  },
  { immediate: true },
)

function startProbe() {
  probing.value = true
  void jsb
    .invoke('download:probe', { url: props.url })
    .then((r) => {
      probe.value = r
      // 默认画质在这个视频上不可用时，选中不超过它的最高可用画质
      if (r.ok && !r.qualities[quality.value]?.available) {
        const next = DOWNLOAD_QUALITIES.find((q) => r.qualities[q].available && !isAudioQuality(q) && q !== 'best' && Number(q) <= Number(quality.value))
        quality.value = next ?? (r.qualities.best.available ? 'best' : 'audio-m4a')
      }
    })
    .catch(() => {})
    .finally(() => (probing.value = false))
}

async function install() {
  error.value = ''
  const r = await jsb.invoke('download:install-components').catch(() => ({ ok: false }))
  refreshComponents()
  if (!r.ok) error.value = t('downloadComponentsFailed')
}

async function start(force = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  lowSpace.value = null
  try {
    const r = await jsb.invoke('download:start', { url: props.url, quality: quality.value, force })
    if (r.ok) {
      props.onStarted()
      props.onClose()
      return
    }
    if (r.error === 'low-space') lowSpace.value = { free: r.freeBytes, need: r.needBytes }
    else error.value = t(DOWNLOAD_ERROR_TEXT[r.error])
  } finally {
    busy.value = false
  }
}

function openAll() {
  jsb.send('download:open-page', { focus: activeTask.value?.id ?? doneTask.value?.id, entry: 'player' })
  props.onClose()
}

function playLocal() {
  if (!doneTask.value) return
  void jsb.invoke('download:play', { id: doneTask.value.id })
  props.onClose()
}

const tiers = VIDEO_TIERS.map((n) => String(n) as DownloadQuality)
const list: DownloadQuality[] = ['best', ...tiers, 'audio-m4a', 'audio-mp3']
</script>

<template>
  <div class="pop" role="dialog" :aria-label="t('downloadTitle')">
    <header class="pop-head">
      <div class="pop-head-text">
        <div class="pop-title">{{ t('downloadTitle') }}</div>
        <div class="pop-sub" :title="title">{{ title }}</div>
      </div>
    </header>

    <!-- 组件未安装 / 安装中 -->
    <section v-if="!status || status === 'missing' || status === 'installing' || status === 'error'" class="pop-body">
      <p class="pop-text">
        {{
          components?.downloadSize
            ? t('downloadComponentsNeeded', { size: formatBytes(components.downloadSize) })
            : t('downloadComponentsNeededNoSize')
        }}
      </p>
      <p class="pop-fine">{{ t('downloadRightsNotice') }}</p>
      <div v-if="status === 'installing'" class="bar"><i :style="{ width: `${Math.round((components?.progress ?? 0) * 100)}%` }"></i></div>
      <p v-if="status === 'installing'" class="pop-fine">{{ t('downloadComponentsInstalling', { pct: Math.floor((components?.progress ?? 0) * 100) }) }}</p>
      <p v-if="error || status === 'error'" class="pop-error">{{ error || t('downloadComponentsFailed') }}</p>
      <footer class="pop-foot">
        <button type="button" class="btn primary" :disabled="!status || status === 'installing'" @click="install()">
          {{ t('downloadInstallComponents') }}
        </button>
      </footer>
    </section>

    <!-- 当前平台没有可用的上游构建 -->
    <section v-else-if="status === 'unsupported'" class="pop-body">
      <p class="pop-text">{{ t('downloadUnsupported') }}</p>
    </section>

    <template v-else>
      <!-- 已在下载 -->
      <section v-if="activeTask" class="pop-body">
        <p class="pop-text">{{ t('downloadAlreadyRunning') }}</p>
        <p class="pop-fine">{{ taskStatus(activeTask) }}</p>
        <div class="bar" :class="{ paused: activeTask.state !== 'running' }"><i :style="{ width: `${Math.round((activeTask.progress ?? 0) * 100)}%` }"></i></div>
        <footer class="pop-foot">
          <button type="button" class="btn" @click="openAll()">{{ t('downloadAll') }}</button>
        </footer>
      </section>

      <!-- 已下载过，文件还在 -->
      <section v-else-if="doneTask && !again" class="pop-body">
        <p class="pop-text done">
          <Icon :d="ICONS.check" :size="18" />
          {{ t('downloadAlreadyDone', { quality: taskQuality(doneTask) }) }}
        </p>
        <footer class="pop-foot">
          <button type="button" class="btn" @click="again = true">{{ t('downloadAgain') }}</button>
          <button type="button" class="btn primary" @click="playLocal()">{{ t('downloadPlay') }}</button>
        </footer>
      </section>

      <!-- 画质列表 -->
      <section v-else class="pop-body">
        <p v-if="blocked" class="pop-error">{{ t(DOWNLOAD_ERROR_TEXT[blocked]) }}</p>
        <div class="qualities" role="radiogroup" :aria-label="t('downloadQuality')">
          <label v-for="q in list" :key="q" class="q" :class="{ disabled: !available(q) || !!blocked }">
            <input v-model="quality" type="radio" name="quality" :value="q" :disabled="!available(q) || !!blocked" />
            <span class="q-name">{{ label(q) }}</span>
            <span class="q-size">{{ available(q) ? sizeText(q) : t('downloadQualityUnavailable') }}</span>
          </label>
        </div>
        <p v-if="codecHint" class="pop-fine">{{ t('downloadCodecHint') }}</p>
        <p v-if="probe && !probe.ok && !blocked" class="pop-fine">{{ t('downloadProbeFailed') }}</p>
        <p v-if="lowSpace" class="pop-warn">
          {{ t('downloadLowSpace', { free: formatBytes(lowSpace.free), need: formatBytes(lowSpace.need) }) }}
        </p>
        <p v-if="error" class="pop-error">{{ error }}</p>
        <div class="pop-dir">{{ t('downloadSaveTo', { dir: storage?.dirLabel ?? '' }) }}</div>
        <footer class="pop-foot">
          <button type="button" class="btn" @click="openAll()">{{ t('downloadAll') }}</button>
          <button v-if="lowSpace" type="button" class="btn primary" :disabled="busy" @click="start(true)">{{ t('downloadAnyway') }}</button>
          <button v-else type="button" class="btn primary" :disabled="busy || !!blocked" @click="start()">{{ t('download') }}</button>
        </footer>
      </section>
    </template>
  </div>
</template>

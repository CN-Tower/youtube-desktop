<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { ComponentsError } from '../../shared/components'
import type { DownloadQuality, DownloadStorage, DownloadTask, ProbeResult } from '../../shared/download'
import { DOWNLOAD_QUALITIES, isAudioQuality, VIDEO_TIERS } from '../../shared/download'
import { DOWNLOAD_ERROR_TEXT } from '../../shared/download-text'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { formatBytes, qualityName, taskStatus } from './format'
import Icon from './Icon.vue'
import Thumb from './Thumb.vue'
import { isActive, refreshComponents, useComponents, useTasks } from './store'

/**
 * 播放页的下载面板（specs/2026-12-17-download-videos.md 9.1）。下载动作只由这里的按钮点击触发（隔离世界），
 * 不经过主世界的 postMessage，页面脚本没有办法触发下载。
 * - 没下载过：画质列表。探测不阻塞下载：打开时立即显示所有画质，探测结果回来后再把不可用的画质置灰、补上体积；
 *   点"下载"后面板不关，换成下载中的样子；
 * - 下载中、已下载：左边封面，右边状态和进度条。下载中可以暂停、继续、删除；已下载可以删除文件、再次下载、播放；
 * - 本地播放页（recordId，正在播放这条记录）：只显示这条记录，按钮是"在线原视频"，不显示删除。
 */
const props = defineProps<{
  /** 打开弹层时的页面地址和标题（主进程会用 downloadTarget 重新判断） */
  url: string
  videoId: string
  pageTitle: string
  /** 本地播放页：正在播放的下载记录 */
  recordId?: string
  onClose(): void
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
const failure = computed(() => components.value?.failure)
/** 失败类别 → 词表 key；具体原因在 failure.detail 里 */
const FAILURE_TEXT: Record<ComponentsError, Parameters<typeof t>[0]> = {
  network: 'downloadComponentsFailureNetwork',
  verify: 'downloadComponentsFailureVerify',
  download: 'downloadComponentsFailureDownload',
  selftest: 'downloadComponentsFailureSelftest',
}
const info = computed(() => (probe.value?.ok ? probe.value : null))
const blocked = computed(() => {
  const p = probe.value
  // 直播中、未开播、需要登录、不可用：显示原因，不能下载；其它探测失败（网络、机器人验证）仍可以直接下载
  if (p && !p.ok && (p.error === 'live' || p.error === 'login-required' || p.error === 'unavailable' || p.error === 'drm')) return p.error
  return null
})
const local = computed(() => !!props.recordId)
/** YouTube 页面上可以用 i.ytimg.com 的封面；本地播放页的 CSP 只放行 data: 图片 */
const remote = location.protocol === 'https:'
const title = computed(() => info.value?.title || props.pageTitle)
const mine = computed(() => tasks.value.filter((x) => x.videoId === props.videoId))
const activeTask = computed<DownloadTask | undefined>(() => (local.value ? undefined : mine.value.find(isActive)))
/** 最近一次下载完成、文件还在的；本地播放页是正在播放的这条 */
const doneTask = computed<DownloadTask | undefined>(() => {
  if (props.recordId) return tasks.value.find((x) => x.id === props.recordId)
  return mine.value
    .filter((x) => x.state === 'done' && x.fileExists !== false)
    .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt))[0]
})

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

// 组件就绪后再探测：没有组件时 yt-dlp 也跑不起来。本地播放页只看这条记录，不探测
watch(
  status,
  (s) => {
    if (s === 'ready' && !local.value && !probe.value && !probing.value) startProbe()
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
      // 面板不关：任务列表的推送比这个返回先到，下一帧就是下载中的样子（封面、进度条）
      again.value = false
      return
    }
    if (r.error === 'low-space') lowSpace.value = { free: r.freeBytes, need: r.needBytes }
    else error.value = t(DOWNLOAD_ERROR_TEXT[r.error])
  } finally {
    busy.value = false
  }
}

/** 下载管理：播放页先回到主界面，主页面打开下载管理 modal，定位到这个视频的任务（download 10.2） */
function openManager() {
  jsb.send('download:open-page', { focus: activeTask.value?.id ?? doneTask.value?.id, entry: 'player' })
  props.onClose()
}

/** 下载中的操作：暂停、继续；删除是取消下载、删掉中间文件并从列表里移除 */
const controlling = ref(false)
async function control(action: 'pause' | 'resume' | 'delete') {
  const task = activeTask.value
  if (!task || controlling.value) return
  controlling.value = true
  try {
    await jsb.invoke('download:control', { id: task.id, action })
  } finally {
    controlling.value = false
  }
}

/**
 * 已下载的删除文件：移到废纸篓 / 回收站（download 10.3），可以恢复。点两次：第一次按钮变成"确认删除"，
 * 下面说明文件会移到哪里，免得误点
 */
const confirmDelete = ref(false)
const deleting = ref(false)
watch(doneTask, () => (confirmDelete.value = false))
async function deleteDone() {
  const task = doneTask.value
  if (!task || deleting.value) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  deleting.value = true
  error.value = ''
  try {
    const r = await jsb.invoke('download:delete-file', { id: task.id })
    if (r.ok) confirmDelete.value = false
    else error.value = t(r.error === 'trash-failed' ? 'downloadsTrashFailed' : 'downloadErrorUnknown')
  } finally {
    deleting.value = false
  }
}

/** 本地播放页的"在线原视频"：在当前播放页打开原视频，后退可以回到本地播放 */
function watchOnline() {
  if (!props.recordId) return
  jsb.send('local:action', { id: props.recordId, action: 'online' })
  props.onClose()
}
const activeIndeterminate = computed(() => {
  const x = activeTask.value
  return !!x && x.state === 'running' && (x.progress === undefined || x.phase === 'extract')
})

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
        <!-- "下载管理"和左边的"下载"在同一行 -->
        <div class="pop-title-row">
          <div class="pop-title">{{ t('downloadTitle') }}</div>
          <button type="button" class="link manager" @click="openManager()">
            <Icon :d="ICONS.openInNew" :size="16" />{{ t('downloadManager') }}
          </button>
        </div>
        <div class="pop-sub" :title="title">{{ title }}</div>
      </div>
    </header>

    <!-- 本地播放页：正在播放的这条记录，不显示删除，可以去看在线的原视频 -->
    <section v-if="local" class="pop-body">
      <div v-if="doneTask" class="active">
        <Thumb :task="doneTask" :remote="remote" class="active-cover" />
        <div class="active-main">
          <div class="active-status" :title="taskStatus(doneTask)">{{ taskStatus(doneTask) }}</div>
          <div class="bar done"><i style="width: 100%"></i></div>
        </div>
      </div>
      <footer class="pop-foot">
        <button type="button" class="btn primary" @click="watchOnline()">
          <Icon :d="ICONS.openInNew" :size="16" />{{ t('downloadWatchOriginal') }}
        </button>
      </footer>
    </section>

    <!-- 组件未安装 / 安装中 -->
    <section v-else-if="!status || status === 'missing' || status === 'installing' || status === 'error'" class="pop-body">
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
      <p v-if="failure" class="pop-error">
        <span class="pop-error-title">{{ t('downloadComponentsFailureTitle') }} · {{ t(FAILURE_TEXT[failure.kind]) }}</span>
        <span v-if="failure.component || failure.file" class="pop-error-detail">
          {{ failure.component === 'ffmpeg' ? 'FFmpeg' : failure.component === 'yt-dlp' ? 'yt-dlp' : '' }}{{ failure.file ? ` · ${failure.file}` : '' }}
        </span>
        <span class="pop-error-detail">{{ failure.detail }}</span>
        <span v-if="failure.downloaded" class="pop-error-detail">
          {{ t('downloadComponentsFailureResume', { done: formatBytes(failure.downloaded) }) }}
        </span>
        <span class="pop-error-hint">{{ t('downloadComponentsManualHint') }}</span>
      </p>
      <p v-else-if="error || status === 'error'" class="pop-error">{{ error || t('downloadComponentsFailed') }}</p>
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
      <!-- 下载中：左边封面，右边状态和进度条；删除、暂停 / 继续 -->
      <section v-if="activeTask" class="pop-body">
        <div class="active">
          <Thumb :task="activeTask" :remote="remote" class="active-cover" />
          <div class="active-main">
            <div class="active-status" :title="taskStatus(activeTask)">{{ taskStatus(activeTask) }}</div>
            <div class="bar" :class="{ paused: activeTask.state !== 'running', indeterminate: activeIndeterminate }">
              <i :style="{ width: `${Math.round((activeTask.progress ?? 0) * 100)}%` }"></i>
            </div>
          </div>
        </div>
        <footer class="pop-foot">
          <button type="button" class="btn danger-line" :disabled="controlling" @click="control('delete')">
            <Icon :d="ICONS.trash" :size="16" />{{ t('downloadDelete') }}
          </button>
          <button v-if="activeTask.state === 'paused'" type="button" class="btn primary" :disabled="controlling" @click="control('resume')">
            <Icon :d="ICONS.play" :size="16" />{{ t('downloadResume') }}
          </button>
          <button v-else type="button" class="btn primary" :disabled="controlling" @click="control('pause')">
            <Icon :d="ICONS.pause" :size="16" />{{ t('downloadPause') }}
          </button>
        </footer>
      </section>

      <!-- 已下载过，文件还在：和下载中一样显示封面和（满的）进度条；删除文件、再次下载、播放 -->
      <section v-else-if="doneTask && !again" class="pop-body">
        <div class="active">
          <Thumb :task="doneTask" :remote="remote" class="active-cover" />
          <div class="active-main">
            <div class="active-status" :title="taskStatus(doneTask)">{{ taskStatus(doneTask) }}</div>
            <div class="bar done"><i style="width: 100%"></i></div>
          </div>
        </div>
        <p v-if="confirmDelete" class="pop-warn">
          {{ t(jsb.platform.isMacUi ? 'downloadsDeleteConfirmMac' : 'downloadsDeleteConfirmOther', { title: doneTask.title || doneTask.videoId }) }}
        </p>
        <p v-if="error" class="pop-error">{{ error }}</p>
        <footer class="pop-foot">
          <button type="button" class="btn danger-line" :disabled="deleting" @click="deleteDone()">
            <Icon :d="ICONS.trash" :size="16" />{{ confirmDelete ? t('downloadConfirmDelete') : t('downloadDelete') }}
          </button>
          <span class="pop-foot-gap"></span>
          <button type="button" class="btn" @click="again = true">{{ t('downloadAgain') }}</button>
          <button type="button" class="btn primary" @click="playLocal()">
            <Icon :d="ICONS.play" :size="16" />{{ t('downloadPlay') }}
          </button>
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
          <button v-if="lowSpace" type="button" class="btn primary" :disabled="busy" @click="start(true)">{{ t('downloadAnyway') }}</button>
          <button v-else type="button" class="btn primary" :disabled="busy || !!blocked" @click="start()">{{ t('download') }}</button>
        </footer>
      </section>
    </template>
  </div>
</template>

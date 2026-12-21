<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  filterLibrary,
  isRecordId,
  sortLibrary,
  watchUrl,
  type DownloadStorage,
  type DownloadTask,
  type LibraryKind,
  type LibrarySort,
} from '../../shared/download'
import { DOWNLOAD_ERROR_TEXT } from '../../shared/download-text'
import type { MessageKey } from '../../shared/i18n'
import { formatBytes } from '../download/format'
import Icon from '../download/Icon.vue'
import { useTasks } from '../download/store'
import TaskRow from '../download/TaskRow.vue'
import { ICONS } from '../shared/icons'
import { t } from '../shared/i18n'
import { jsb } from '../shared/jsb'
import LibraryCard from './LibraryCard.vue'
import { DOWNLOADS_API } from './api'

/**
 * 下载管理（specs/2026-12-17-download-videos.md 10.3、10.4）：主页面上的 modal，列出客户端下载过的视频，可以搜索、筛选、播放、删除，
 * 也显示进行中的任务。数据来自 download:list，之后跟随 download:tasks 推送；页面拿不到文件路径，所有操作只传任务 ID。
 */
const api = inject(DOWNLOADS_API)!
const tasks = useTasks()
/** YouTube 页面上进行中的任务用 i.ytimg.com 的缩略图；启动页、网络错误页（CSP 只放行 data: 图片）用本地缩略图 */
const remoteThumb = location.protocol === 'https:'

const query = ref('')
const kind = ref<LibraryKind>('all')
const sort = ref<LibrarySort>('recent')
const storage = ref<DownloadStorage | null>(null)
const searchEl = ref<HTMLInputElement | null>(null)

const KINDS: { id: LibraryKind; label: MessageKey }[] = [
  { id: 'all', label: 'downloadsFilterAll' },
  { id: 'video', label: 'downloadsFilterVideo' },
  { id: 'audio', label: 'downloadsFilterAudio' },
]
const SORTS: { id: LibrarySort; label: MessageKey }[] = [
  { id: 'recent', label: 'downloadsSortRecent' },
  { id: 'played', label: 'downloadsSortPlayed' },
  { id: 'title', label: 'downloadsSortTitle' },
  { id: 'size', label: 'downloadsSortSize' },
  { id: 'duration', label: 'downloadsSortDuration' },
]

/** 下载中：排队、进行中、已暂停、失败的任务，已取消的不显示（download 10.3） */
const activeAll = computed(() => tasks.value.filter((x) => x.state === 'queued' || x.state === 'running' || x.state === 'paused' || x.state === 'failed'))
const doneAll = computed(() => tasks.value.filter((x) => x.state === 'done'))
const active = computed(() => filterLibrary(activeAll.value, { query: query.value, kind: kind.value }))
const done = computed(() => sortLibrary(filterLibrary(doneAll.value, { query: query.value, kind: kind.value }), sort.value))
const hasAny = computed(() => activeAll.value.length > 0 || doneAll.value.length > 0)
const filtering = computed(() => !!query.value.trim() || kind.value !== 'all')

/** 顶部统计：已下载的条数、文件总大小（只算文件还在的）、磁盘剩余空间 */
const stats = computed(() => {
  const s = storage.value
  if (!s) return ''
  const parts = [t('downloadsStatsCount', { count: s.count })]
  if (s.usedBytes > 0) parts.push(t('downloadsStatsSize', { size: formatBytes(s.usedBytes) }))
  if (s.freeBytes !== undefined) parts.push(t('downloadsStatsFree', { free: formatBytes(s.freeBytes) }))
  return parts.join(' · ')
})

// ---- 保存位置、磁盘空间（download:storage）----

let storageTimer = 0
function refreshStorage(delay = 400) {
  window.clearTimeout(storageTimer)
  storageTimer = window.setTimeout(() => {
    void jsb
      .invoke('download:storage')
      .then((s) => (storage.value = s))
      .catch(() => {})
  }, delay)
}
// 任务完成、删除文件后文件总大小和剩余空间会变；进度推送很频繁，只在状态和文件变化时刷新
watch(
  () => tasks.value.map((x) => `${x.id}:${x.state}:${x.fileExists}:${x.fileSize ?? ''}`).join('|'),
  () => refreshStorage(),
)

function openDir() {
  void jsb.invoke('download:open-dir')
}
async function changeDir() {
  const r = await jsb.invoke('download:choose-dir').catch(() => ({ ok: false as const }))
  if (r.ok) refreshStorage(0)
}

// ---- 定位（download 10.3"定位"）----

const flashId = ref<string | null>(null)
let flashTimer = 0
let pendingFocus: string | null = null

/** 滚动到对应条目并高亮 2s；条目还没出现（列表还在加载）时等列表变化后再找 */
async function focusTask(id: string) {
  await nextTick()
  const root = rootEl.value
  const el = root?.querySelector<HTMLElement>(`[data-id="${id}"]`)
  if (!el) {
    pendingFocus = id
    return
  }
  pendingFocus = null
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  if (el.classList.contains('card')) el.focus({ preventScroll: true })
  flashId.value = id
  window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => (flashId.value = null), 2000)
}
watch(tasks, (list) => {
  if (!pendingFocus) return
  // 列表已经读到、里面没有这一项（记录已被移除）时放弃定位
  if (list.length && !list.some((x) => x.id === pendingFocus)) pendingFocus = null
  else void focusTask(pendingFocus)
})

function requestFocus(id: string) {
  // 要定位的条目被搜索、筛选隐藏了：清掉筛选再找
  const task = tasks.value.find((x) => x.id === id)
  if (task && !filterLibrary([task], { query: query.value, kind: kind.value }).length) {
    query.value = ''
    kind.value = 'all'
  }
  void focusTask(id)
}

// ---- 卡片的"更多"菜单 ----

interface MenuState {
  task: DownloadTask
  top: number
  left: number
}
const menu = ref<MenuState | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const MENU_WIDTH = 220

function openMenu(task: DownloadTask, anchor: HTMLElement) {
  if (menu.value?.task.id === task.id) {
    menu.value = null
    return
  }
  const r = anchor.getBoundingClientRect()
  // 菜单默认在按钮右下方展开，贴近窗口右边缘时向左展开；下方放不下时向上展开（高度按最多 7 项估算）
  const height = task.fileExists === false ? 96 : 260
  const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
  const top = r.bottom + 4 + height > window.innerHeight ? Math.max(64, r.top - 4 - height) : r.bottom + 4
  menu.value = { task, top, left }
  void nextTick(() => menuEl.value?.querySelector<HTMLElement>('button')?.focus())
}
function closeMenu() {
  menu.value = null
}
function menuAction(fn: (task: DownloadTask) => void) {
  const task = menu.value?.task
  closeMenu()
  if (task) fn(task)
}

// ---- 操作 ----

/**
 * 播放已下载的视频：在播放页打开，下载管理保持打开（2026-12-18 按用户要求）。单窗口模式下播放页盖在主窗口上，
 * 回到主界面（悬浮窗）时下载管理还在，可以接着点下一个
 */
function play(task: DownloadTask) {
  void jsb.invoke('download:play', { id: task.id })
}
/** 在线观看原视频：在播放页打开，关闭下载管理 */
function watchOnline(task: DownloadTask) {
  // 交给主进程按视频地址分流，在播放页打开原视频
  jsb.send('video:open', { url: watchUrl(task.videoId) })
  api.close()
}
function openFile(task: DownloadTask) {
  void jsb.invoke('download:open-file', { id: task.id })
}
function reveal(task: DownloadTask) {
  void jsb.invoke('download:reveal', { id: task.id })
}
function removeFromList(task: DownloadTask) {
  void jsb.invoke('download:control', { id: task.id, action: 'remove' })
}

/** 文件不在了的卡片："重新下载"同一画质；空间可能不足时提示，再点一次"仍然下载" */
const cardBusy = ref<Record<string, boolean>>({})
const cardMessage = ref<Record<string, string>>({})
const cardLowSpace = ref<Record<string, boolean>>({})
async function redownload(task: DownloadTask, force: boolean) {
  cardBusy.value = { ...cardBusy.value, [task.id]: true }
  cardMessage.value = { ...cardMessage.value, [task.id]: '' }
  try {
    const r = await jsb.invoke('download:start', { url: watchUrl(task.videoId), quality: task.quality, force })
    if (r.ok) {
      cardLowSpace.value = { ...cardLowSpace.value, [task.id]: false }
      void focusTask(r.id)
    } else if (r.error === 'low-space') {
      cardLowSpace.value = { ...cardLowSpace.value, [task.id]: true }
      cardMessage.value = {
        ...cardMessage.value,
        [task.id]: t('downloadLowSpace', { free: formatBytes(r.freeBytes), need: formatBytes(r.needBytes) }),
      }
    } else {
      cardMessage.value = { ...cardMessage.value, [task.id]: t(DOWNLOAD_ERROR_TEXT[r.error]) }
    }
  } catch {
    cardMessage.value = { ...cardMessage.value, [task.id]: t('downloadErrorUnknown') }
  } finally {
    cardBusy.value = { ...cardBusy.value, [task.id]: false }
  }
}

// ---- 删除文件（download 10.3"删除文件"）----

const confirmTask = ref<DownloadTask | null>(null)
const deleting = ref(false)
const deleteError = ref('')
const confirmEl = ref<HTMLElement | null>(null)
let confirmReturn: HTMLElement | null = null

function askDelete(task: DownloadTask) {
  confirmReturn = (rootEl.value?.getRootNode() as ShadowRoot | null)?.activeElement as HTMLElement | null
  confirmTask.value = task
  deleteError.value = ''
  void nextTick(() => confirmEl.value?.querySelector<HTMLElement>('.btn.danger')?.focus())
}
function cancelDelete() {
  confirmTask.value = null
  confirmReturn?.focus?.()
  confirmReturn = null
}
async function confirmDelete() {
  const task = confirmTask.value
  if (!task || deleting.value) return
  deleting.value = true
  try {
    const r = await jsb.invoke('download:delete-file', { id: task.id })
    if (r.ok) {
      confirmTask.value = null
      confirmReturn = null
    } else deleteError.value = t(r.error === 'trash-failed' ? 'downloadsTrashFailed' : 'downloadErrorUnknown')
  } catch {
    deleteError.value = t('downloadErrorUnknown')
  } finally {
    deleting.value = false
  }
}
const confirmText = computed(() => {
  const task = confirmTask.value
  if (!task) return ''
  // 废纸篓（macOS）/ 回收站（Windows、Linux）
  return t(jsb.platform.isMacUi ? 'downloadsDeleteConfirmMac' : 'downloadsDeleteConfirmOther', { title: task.title || task.videoId })
})

// ---- 全部删除：当前"已下载"列表里的全部（跟随搜索和筛选），按钮下方弹出确认 ----

interface DeleteAllState {
  top: number
  left: number
}
const deleteAll = ref<DeleteAllState | null>(null)
const deleteAllEl = ref<HTMLElement | null>(null)
const deletingAll = ref(false)
const deleteAllError = ref('')
const POPOVER_WIDTH = 300
let deleteAllReturn: HTMLElement | null = null

function openDeleteAll(anchor: HTMLElement) {
  if (deleteAll.value) return closeDeleteAll()
  closeMenu()
  const r = anchor.getBoundingClientRect()
  // 右边缘和按钮对齐，在按钮下方展开；贴近窗口左边时往右挪
  const left = Math.max(8, Math.min(r.right - POPOVER_WIDTH, window.innerWidth - POPOVER_WIDTH - 8))
  deleteAll.value = { top: r.bottom + 6, left }
  deleteAllError.value = ''
  deleteAllReturn = anchor
  void nextTick(() => deleteAllEl.value?.querySelector<HTMLElement>('.btn:not(.danger)')?.focus())
}
function closeDeleteAll() {
  if (deletingAll.value || !deleteAll.value) return
  deleteAll.value = null
  deleteAllReturn?.focus()
  deleteAllReturn = null
}
const deleteAllText = computed(() =>
  t(jsb.platform.isMacUi ? 'downloadsDeleteAllConfirmMac' : 'downloadsDeleteAllConfirmOther', { count: done.value.length }),
)
async function confirmDeleteAll() {
  if (deletingAll.value) return
  const ids = done.value.map((x) => x.id)
  if (!ids.length) return closeDeleteAll()
  deletingAll.value = true
  deleteAllError.value = ''
  try {
    const r = await jsb.invoke('download:delete-files', { ids })
    deletingAll.value = false
    if (r.failed) deleteAllError.value = t('downloadsDeleteAllFailed', { count: r.failed })
    else closeDeleteAll()
  } catch {
    deletingAll.value = false
    deleteAllError.value = t('downloadErrorUnknown')
  }
}
// 列表空了（全删完、换了筛选）就收起
watch(
  () => done.value.length,
  (n) => {
    if (!n && !deletingAll.value) deleteAll.value = null
  },
)

// ---- 键盘与点击 ----

const rootEl = ref<HTMLElement | null>(null)
const bodyEl = ref<HTMLElement | null>(null)

function shadowActive(): Element | null {
  return (rootEl.value?.getRootNode() as ShadowRoot | null)?.activeElement ?? null
}
function inTextInput() {
  const el = shadowActive()
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
}

/**
 * modal 里的按键（由 index.ts 的捕获监听调用）：Esc 依次关确认框、菜单、清搜索，最后关闭 modal；"/" 聚焦搜索框；
 * 焦点在卡片上时 Enter 播放、Delete 删除（download 10.3）
 */
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    if (confirmTask.value) cancelDelete()
    else if (deleteAll.value) closeDeleteAll()
    else if (menu.value) closeMenu()
    else if (shadowActive() === searchEl.value && query.value) query.value = ''
    else api.close()
    return
  }
  // "/" 聚焦搜索框（download 10.3），输入框里照常输入
  if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !inTextInput() && !confirmTask.value) {
    e.preventDefault()
    searchEl.value?.focus()
    searchEl.value?.select()
    return
  }
  // macOS 键盘上的 delete 键是 Backspace
  if (e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace') {
    const el = shadowActive()
    if (!(el instanceof HTMLElement) || !el.classList.contains('card') || confirmTask.value) return
    const task = done.value.find((x) => x.id === el.dataset.id)
    if (!task || task.fileExists === false) return
    e.preventDefault()
    if (e.key === 'Enter') play(task)
    else askDelete(task)
  }
}

/**
 * 点菜单、全部删除确认的外面时关闭它们。监听挂在 modal 自己的 shadow root 上：挂在 window 上时，浏览器会把 closed Shadow DOM
 * 里的节点从 composedPath 里去掉，点菜单项、确认按钮也会被当成点了外面，弹层在 click 之前就关了。
 * modal 的遮罩盖住整个页面，外面的点击都落在 shadow root 里
 */
function onPointerDown(e: PointerEvent) {
  const path = e.composedPath()
  // 点"全部删除"按钮本身由按钮的 click 切换，这里不先关掉
  if (deleteAll.value && !(deleteAllEl.value && path.includes(deleteAllEl.value)) && !(deleteAllReturn && path.includes(deleteAllReturn))) {
    closeDeleteAll()
  }
  if (!menu.value) return
  if (menuEl.value && path.includes(menuEl.value)) return
  closeMenu()
}

// 打开时要定位的任务（通知、播放页弹层的"下载管理"）
watch(
  () => api.focus.value,
  (f) => {
    if (f && isRecordId(f.id)) requestFocus(f.id)
  },
  { immediate: true },
)

let shadowRoot: ShadowRoot | null = null
onMounted(() => {
  api.setKeyHandler(onKey)
  shadowRoot = (rootEl.value?.getRootNode() as ShadowRoot | null) ?? null
  shadowRoot?.addEventListener('pointerdown', onPointerDown as EventListener, true)
  window.addEventListener('resize', closeMenu)
  window.addEventListener('resize', closeDeleteAll)
  bodyEl.value?.addEventListener('scroll', closeMenu, { passive: true })
  bodyEl.value?.addEventListener('scroll', closeDeleteAll, { passive: true })
  refreshStorage(0)
})
onBeforeUnmount(() => {
  shadowRoot?.removeEventListener('pointerdown', onPointerDown as EventListener, true)
  window.removeEventListener('resize', closeMenu)
  window.removeEventListener('resize', closeDeleteAll)
  window.clearTimeout(storageTimer)
  window.clearTimeout(flashTimer)
})
// 每次打开时刷新保存位置和磁盘空间（文件可能在客户端外被删了，主进程同时会重新确认文件是否还在）
watch(
  () => tasks.value.length,
  () => refreshStorage(),
)
</script>

<template>
  <div class="mask" @mousedown.self="api.close()">
    <div ref="rootEl" class="dialog-main" role="dialog" aria-modal="true" aria-labelledby="ytdc-dl-title">
      <header class="head">
        <div class="head-row">
          <h2 id="ytdc-dl-title" class="title">{{ t('downloads') }}</h2>
          <label class="search">
            <Icon :d="ICONS.search" :size="18" />
            <input
              ref="searchEl"
              v-model="query"
              type="search"
              spellcheck="false"
              autocomplete="off"
              data-autofocus
              :placeholder="t('downloadsSearch')"
              :aria-label="t('downloadsSearch')"
            />
          </label>
          <button type="button" class="icon-btn close" :title="t('close')" :aria-label="t('close')" @click="api.close()">
            <Icon :d="ICONS.close" />
          </button>
        </div>
        <div class="head-row sub">
          <span class="stats">{{ stats }}</span>
          <div class="controls">
            <div class="segmented" role="radiogroup" :aria-label="t('downloadsFilterLabel')">
              <button
                v-for="k in KINDS"
                :key="k.id"
                type="button"
                role="radio"
                :aria-checked="kind === k.id"
                :class="{ on: kind === k.id }"
                @click="kind = k.id"
              >
                {{ t(k.label) }}
              </button>
            </div>
            <select v-model="sort" class="select" :aria-label="t('downloadsSortLabel')">
              <option v-for="s in SORTS" :key="s.id" :value="s.id">{{ t(s.label) }}</option>
            </select>
          </div>
        </div>
      </header>

      <div ref="bodyEl" class="body">
        <p v-if="!hasAny" class="empty-state">{{ t('downloadsEmpty') }}</p>

        <template v-else>
          <section v-if="active.length" class="section">
            <h3>{{ t('downloadsActive', { count: active.length }) }}</h3>
            <div class="task-list">
              <TaskRow v-for="task in active" :key="task.id" :task="task" :remote-thumb="remoteThumb" :flash="flashId === task.id" />
            </div>
          </section>

          <section class="section">
            <div class="section-head">
              <h3>{{ t('downloadsDone') }}</h3>
              <button
                v-if="done.length"
                type="button"
                class="btn danger-line small delete-all"
                aria-haspopup="dialog"
                :aria-expanded="!!deleteAll"
                @click="openDeleteAll($event.currentTarget as HTMLElement)"
              >
                <Icon :d="ICONS.trash" :size="16" />{{ t('downloadsDeleteAll') }}
              </button>
            </div>
            <p v-if="!done.length" class="empty-state small">
              {{ filtering ? t('downloadsNoMatch') : t('downloadsEmpty') }}
            </p>
            <div v-else class="grid">
              <LibraryCard
                v-for="task in done"
                :key="task.id"
                :task="task"
                :flash="flashId === task.id"
                :busy="!!cardBusy[task.id]"
                :message="cardMessage[task.id] ?? ''"
                :low-space="!!cardLowSpace[task.id]"
                @play="play(task)"
                @menu="(anchor) => openMenu(task, anchor)"
                @delete="askDelete(task)"
                @redownload="(force) => redownload(task, force)"
              />
            </div>
          </section>
        </template>
      </div>

      <footer class="footer">
        <template v-if="storage">
          <span class="footer-dir" :title="storage.dirLabel">{{ t('downloadsSaveTo', { dir: storage.dirLabel }) }}</span>
          <button type="button" class="btn" @click="openDir()">{{ t('downloadsOpenDir') }}</button>
          <button type="button" class="btn" @click="changeDir()">{{ t('downloadsChangeDir') }}</button>
        </template>
        <!-- 右侧：打开设置的"下载"分组（默认画质、同时下载数、通知、登录信息、组件） -->
        <button type="button" class="btn footer-settings" @click="api.openSettings()">
          <Icon :d="ICONS.settingsOutline" :size="16" />{{ t('downloadSettings') }}
        </button>
      </footer>
    </div>

    <!-- 卡片的"更多"菜单；文件不在了时只剩"在线观看原视频"和"从列表中移除" -->
    <div v-if="menu" ref="menuEl" class="menu" role="menu" :style="{ top: `${menu.top}px`, left: `${menu.left}px` }">
      <template v-if="menu.task.fileExists !== false">
        <button type="button" role="menuitem" @click="menuAction(play)">
          <Icon :d="ICONS.play" :size="18" />{{ t('downloadPlay') }}
        </button>
        <button type="button" role="menuitem" @click="menuAction(watchOnline)">
          <Icon :d="ICONS.openInNew" :size="18" />{{ t('downloadsWatchOnline') }}
        </button>
        <button type="button" role="menuitem" @click="menuAction(openFile)">
          <Icon :d="ICONS.window" :size="18" />{{ t('downloadsOpenWithSystem') }}
        </button>
        <button type="button" role="menuitem" @click="menuAction(reveal)">
          <Icon :d="ICONS.folder" :size="18" />{{ t('downloadReveal') }}
        </button>
        <hr />
        <button type="button" role="menuitem" class="danger" @click="menuAction(askDelete)">
          <Icon :d="ICONS.trash" :size="18" />{{ t('downloadsDeleteFile') }}
        </button>
        <button type="button" role="menuitem" @click="menuAction(removeFromList)">
          <Icon :d="ICONS.close" :size="18" />{{ t('downloadRemove') }}
        </button>
      </template>
      <template v-else>
        <button type="button" role="menuitem" @click="menuAction(watchOnline)">
          <Icon :d="ICONS.openInNew" :size="18" />{{ t('downloadsWatchOnline') }}
        </button>
        <button type="button" role="menuitem" @click="menuAction(removeFromList)">
          <Icon :d="ICONS.close" :size="18" />{{ t('downloadRemove') }}
        </button>
      </template>
    </div>

    <!-- 全部删除的确认：按钮下方的小弹层 -->
    <div
      v-if="deleteAll"
      ref="deleteAllEl"
      class="confirm-pop"
      role="alertdialog"
      :aria-label="t('downloadsDeleteAll')"
      :style="{ top: `${deleteAll.top}px`, left: `${deleteAll.left}px`, width: `${POPOVER_WIDTH}px` }"
    >
      <p class="dialog-text">{{ deleteAllText }}</p>
      <p v-if="deleteAllError" class="dialog-error" role="alert">{{ deleteAllError }}</p>
      <div class="dialog-actions">
        <button type="button" class="btn" :disabled="deletingAll" @click="closeDeleteAll()">{{ t('cancel') }}</button>
        <button type="button" class="btn danger" :disabled="deletingAll" @click="confirmDeleteAll()">
          {{ deletingAll ? t('downloadsDeleting') : t('downloadsDelete') }}
        </button>
      </div>
    </div>

    <!-- 删除确认（download 10.3）：文件移到废纸篓 / 回收站，可以恢复 -->
    <div v-if="confirmTask" class="mask confirm-mask" @mousedown.self="cancelDelete()">
      <div ref="confirmEl" class="dialog" role="alertdialog" aria-modal="true" :aria-label="t('downloadsDeleteFile')">
        <p class="dialog-text">{{ confirmText }}</p>
        <p v-if="deleteError" class="dialog-error" role="alert">{{ deleteError }}</p>
        <div class="dialog-actions">
          <button type="button" class="btn" @click="cancelDelete()">{{ t('cancel') }}</button>
          <button type="button" class="btn danger" :disabled="deleting" @click="confirmDelete()">{{ t('downloadsDelete') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

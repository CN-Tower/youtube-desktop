<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { AccountState, AccountTaskSource } from '../../shared/account'
import { isLanguage, LANGUAGES, type MessageKey } from '../../shared/i18n'
import type { ComponentsError, ComponentsState } from '../../shared/components'
import { DOWNLOAD_QUALITIES, type DownloadQuality, type DownloadStorage } from '../../shared/download'
import { formatBytes, qualityName } from '../download/format'
import { ICONS } from '../shared/icons'
import type { ComponentName } from '../../shared/components'
import { DEFAULT_BOSS_KEY, displayAccelerator, primaryModifierHint } from '../../shared/accelerator'
import type { AppFolder, AppInfo, BossKeyCapture, PatchStatus, UpdateStatus } from '../../shared/ipc'
import {
  isValidProxyUrl,
  ZOOM_STEPS,
  type BossKeySettings,
  type GamepadSettings,
  type MainTheme,
  type PlayerTheme,
  type ProxyMode,
  type Settings,
  type WindowMode,
} from '../../shared/settings'
import { t } from '../shared/i18n'
import { jsb } from '../shared/jsb'
import { MODAL_API, type SettingsTab } from './api'

const api = inject(MODAL_API)!

type Tab = SettingsTab
const tabs: { id: Tab; label: MessageKey }[] = [
  { id: 'general', label: 'tabGeneral' },
  { id: 'window', label: 'tabAppearance' },
  { id: 'network', label: 'tabNetwork' },
  { id: 'account', label: 'tabAccount' },
  { id: 'download', label: 'tabDownload' },
  { id: 'developer', label: 'tabDeveloper' },
  { id: 'shortcuts', label: 'tabShortcuts' },
  { id: 'about', label: 'tabAbout' },
]
const tab = ref<Tab>(api.requestedTab.value ?? 'general')
watch(api.requestedTab, (t) => {
  if (!t) return
  tab.value = t
  api.requestedTab.value = null
})
api.requestedTab.value = null

type ShortcutItem = { label: string; keys: string[] }
const isMacUi = jsb.platform.isMacUi
const mainShortcuts: ShortcutItem[] = [
  { label: t('shortcutSwitchWindow'), keys: ['B', 'Ctrl+Tab'] },
  { label: t('shortcutMaximize'), keys: ['G'] },
  { label: t('shortcutBackForward'), keys: isMacUi ? ['⌘[', '⌘]'] : ['Alt+←', 'Alt+→'] },
  { label: t('shortcutReload'), keys: isMacUi ? ['⌘R'] : ['Ctrl+R', 'F5'] },
  { label: t('shortcutZoomOut'), keys: isMacUi ? ['⌘ + -'] : ['Ctrl + -'] },
  { label: t('shortcutZoomIn'), keys: isMacUi ? ['⌘ + +'] : ['Ctrl + +'] },
  { label: t('shortcutZoomReset'), keys: isMacUi ? ['⌘ + 0'] : ['Ctrl + 0'] },
  ...(isMacUi ? [{ label: t('shortcutOpenSettings'), keys: ['⌘,'] }] : []),
]
const playerShortcuts: ShortcutItem[] = [
  { label: t('shortcutBackToMain'), keys: ['A'] },
  { label: t('shortcutSwitchWindow'), keys: ['B', 'Ctrl+Tab'] },
  { label: t('shortcutMiniPlayer'), keys: ['S'] },
  { label: t('shortcutExitMini'), keys: ['Esc'] },
  { label: t('shortcutTheater'), keys: ['X', 'T'] },
  { label: t('shortcutMaximize'), keys: ['G'] },
]

const settings = ref<Settings | null>(null)
const info = ref<AppInfo | null>(null)
const switching = ref(false)
const pendingMode = ref<WindowMode | null>(null)
const modeError = ref('')

const proxyMode = ref<ProxyMode>('system')
const proxyUrl = ref('')
const proxyError = ref('')
const proxySaved = ref(false)
/** 界面上的代理选项和已保存的不同（还没点"应用"）：应用按钮改成主按钮。地址只在"自定义"下才有意义 */
const proxyDirty = computed(() => {
  const saved = settings.value?.proxy
  if (!saved) return false
  if (proxyMode.value !== saved.mode) return true
  return proxyMode.value === 'custom' && proxyUrl.value.trim() !== saved.url
})

const update = ref<UpdateStatus>({ state: 'idle' })
/** 增量更新：增量包下载好、下次启动生效时显示提示和"立即重启" */
const patch = ref<PatchStatus>({ ready: false })

const account = ref<AccountState | null>(null)
const confirmSignOut = ref(false)
const cookieOpen = ref(false)
const cookieText = ref('')
/** 只在启动时生效的设置：和本次启动实际应用的值不同时，底栏提示重启 */
const gpuPending = computed(() => !!settings.value && !!info.value && settings.value.disableGpu !== info.value.disableGpuApplied)
const devPending = computed(() => !!settings.value && !!info.value && settings.value.devMode !== info.value.devModeApplied)
const needsRestart = computed(() => gpuPending.value || devPending.value)
const footerHint = computed<MessageKey>(() => {
  if (gpuPending.value && devPending.value) return 'restartRequiredHint'
  if (gpuPending.value) return 'gpuRestartHint'
  if (devPending.value) return 'devModeRestartHint'
  return 'settingsAutoApplyHint'
})
const devToolsKeys = isMacUi ? 'F12 / ⌥⌘I' : 'F12 / Ctrl+Shift+I'
const folderError = ref('')

const offs: (() => void)[] = []

function applySettings(s: Settings) {
  settings.value = s
  proxyMode.value = s.proxy.mode
  proxyUrl.value = s.proxy.url
}

/**
 * 网络错误提示页的"打开网络设置"要求预设选中"自定义"：只改界面上的选项，不写入设置，
 * 用户填好地址点底部的"应用"后才保存
 */
function takeRequestedProxyMode() {
  const mode = api.requestedProxyMode.value
  if (!mode) return
  api.requestedProxyMode.value = null
  proxyMode.value = mode
  proxyError.value = ''
  proxySaved.value = false
}

watch(api.requestedProxyMode, (mode) => {
  if (mode) takeRequestedProxyMode()
})

onMounted(async () => {
  offs.push(jsb.on('settings:changed', applySettings))
  offs.push(jsb.on('window-mode:switching', (v) => (switching.value = v)))
  offs.push(jsb.on('update:status', (s) => (update.value = s)))
  offs.push(jsb.on('patch:status', (s) => (patch.value = s)))
  offs.push(jsb.on('settings:open', () => refresh()))
  offs.push(jsb.on('account:state', (s) => (account.value = s)))
  offs.push(jsb.on('boss-key:capture', (c) => void onBossKeyCapture(c)))
  offs.push(jsb.on('download:components-state', (c) => (components.value = c)))
  offs.push(jsb.on('download:tasks', () => refreshStorageSoon()))
  window.addEventListener('resize', updateConfirmSideSoon)
  offs.push(() => window.removeEventListener('resize', updateConfirmSideSoon))
  await refresh()
})
onBeforeUnmount(() => offs.forEach((off) => off()))

async function refresh() {
  const [s, i, a, p] = await Promise.all([
    jsb.invoke('settings:get'),
    jsb.invoke('app:info'),
    jsb.invoke('account:get'),
    jsb.invoke('app:patch-status'),
  ])
  applySettings(s)
  // 刷新拿到设置后再预设，避免被 applySettings 覆盖
  takeRequestedProxyMode()
  info.value = i
  account.value = a
  patch.value = p
}

// ---- 窗口模式 ----
async function chooseMode(mode: WindowMode) {
  if (!settings.value || switching.value) return
  // 确认中又点回当前模式：取消
  if (mode === settings.value.windowMode) {
    pendingMode.value = null
    return
  }
  modeError.value = ''
  info.value = await jsb.invoke('app:info')
  if (info.value.playerOpened) {
    pendingMode.value = mode // 播放页打开时先确认"切换后将重新打开当前视频"
    return
  }
  await doSwitch(mode)
}

async function doSwitch(mode: WindowMode) {
  pendingMode.value = null
  switching.value = true
  try {
    const r = await jsb.invoke('window-mode:set', mode)
    if (!r.ok) modeError.value = r.reason === 'busy' ? t('switchingPleaseWait') : t('switchFailed')
  } finally {
    switching.value = false
    await refresh()
  }
}

const shownMode = computed(() => pendingMode.value ?? settings.value?.windowMode ?? 'multi')

/**
 * 切换确认（播放页打开时）：popover 浮在所选卡片上方。popover 在顶层渲染，不受面板滚动裁剪；
 * 位置用 CSS anchor positioning 跟着卡片。Esc、点击其它位置、切换分组、关闭设置都会取消。
 */
const modeConfirm = ref<HTMLElement | null>(null)
const modeConfirmOk = ref<HTMLButtonElement | null>(null)
const modeGrid = ref<HTMLElement | null>(null)
/** 确认框和卡片的间距：和 settings.css 里 .mode-confirm 的 margin 一致 */
const CONFIRM_GAP = 12
/** 确认框离窗口上边缘至少留这么多 */
const CONFIRM_EDGE = 8
/** 确认框放在卡片上方还是下方，CSS 的位置和小箭头方向都按它 */
const modeConfirmSide = ref<'top' | 'bottom'>('top')
/**
 * 卡片上方放得下就放上方，否则放下方。用卡片的位置和确认框的高度计算，不看确认框当前的位置：
 * 面板滚动时，确认框跟随卡片的位置要晚一帧才更新，同一帧里读到的是旧位置
 */
/** 换边时重新打开确认框产生的 toggle 事件，不当作取消 */
let reopeningConfirm = false
async function updateConfirmSide() {
  const pop = modeConfirm.value
  const card = modeGrid.value?.querySelector('.confirm-anchor')
  if (!pop || !card || !pop.matches(':popover-open')) return
  const needed = pop.offsetHeight + CONFIRM_GAP + CONFIRM_EDGE
  const side = card.getBoundingClientRect().top >= needed ? 'top' : 'bottom'
  if (side === modeConfirmSide.value) return
  modeConfirmSide.value = side
  // popover 打开期间改 position-area，Chromium 不会按新的位置重新定位（面板滚动过之后实测停在旧位置，
  // 和卡片重叠）：等新的 data-side 渲染出来后关掉再打开，焦点留在原来的按钮上
  await nextTick()
  if (!pop.matches(':popover-open')) return
  const root = pop.getRootNode() as ShadowRoot | Document
  const focused = root.activeElement as HTMLElement | null
  reopeningConfirm = true
  try {
    pop.hidePopover()
    pop.showPopover()
  } finally {
    reopeningConfirm = false
  }
  if (focused && pop.contains(focused)) focused.focus()
}
/** 面板滚动、窗口尺寸或缩放变化后重新判断，一帧最多一次 */
let sideFrame = 0
function updateConfirmSideSoon() {
  if (!pendingMode.value || sideFrame) return
  sideFrame = requestAnimationFrame(() => {
    sideFrame = 0
    void updateConfirmSide()
  })
}
watch(pendingMode, async (mode) => {
  // 等卡片的锚点类名渲染出来再显示，popover 才能定位到对应的卡片
  await nextTick()
  const el = modeConfirm.value
  if (!el) return
  const open = el.matches(':popover-open')
  if (mode && !open) {
    // 打开时先按上方显示；放不下时 updateConfirmSide 换到下方
    modeConfirmSide.value = 'top'
    await nextTick()
    el.showPopover()
    modeConfirmOk.value?.focus()
    void updateConfirmSide()
  } else if (!mode && open) el.hidePopover()
})
watch(tab, () => (pendingMode.value = null))

/** popover 被外部关闭（Esc、关闭设置时 mount.ts 调用 hidePopover）：同步取消 */
function onModeConfirmToggle(e: Event) {
  // toggle 事件是异步派发的：换边时关掉再打开会合并成一次 open → open，这里只看最终状态
  if (reopeningConfirm) return
  if ((e as ToggleEvent).newState === 'closed' && !modeConfirm.value?.matches(':popover-open')) pendingMode.value = null
}

/** 点击确认框和卡片以外的位置：取消。卡片上的点击由 chooseMode 处理 */
function onDialogPointerDown(e: PointerEvent) {
  if (!pendingMode.value) return
  const target = e.target as Element | null
  if (!target || modeConfirm.value?.contains(target) || target.closest('.mode-grid')) return
  pendingMode.value = null
}
const subtitle = computed(() => {
  if (switching.value) return t('switchingWindowMode')
  return shownMode.value === 'single' ? t('singleWindowSubtitle') : t('multiWindowSubtitle')
})

// ---- 主界面主题 ----
async function setMainTheme(mode: MainTheme) {
  if (!settings.value || (settings.value.mainTheme ?? 'system') === mode) return
  const r = await jsb.invoke('settings:set', { mainTheme: mode })
  if (r.ok) applySettings(r.settings)
}

// ---- 播放页主题 ----
async function setPlayerTheme(mode: PlayerTheme) {
  if (!settings.value || settings.value.playerTheme === mode) return
  const r = await jsb.invoke('settings:set', { playerTheme: mode })
  if (r.ok) applySettings(r.settings)
}

function onPlayerThemeChange(e: Event) {
  const v = (e.target as HTMLSelectElement).value
  if (v === 'follow' || v === 'light' || v === 'dark') void setPlayerTheme(v)
}

// ---- 窗口缩放 ----
async function setZoom(scale: number) {
  if (!settings.value || settings.value.zoom === scale) return
  const r = await jsb.invoke('settings:set', { zoom: scale as Settings['zoom'] })
  if (r.ok) applySettings(r.settings)
}

// ---- 关闭主窗口时（仅 Windows）----
async function setCloseMain(v: string) {
  if (v !== 'quit' && v !== 'tray') return
  const r = await jsb.invoke('settings:set', { closeMainWindow: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 开机自启 ----
async function setLaunchAtLogin(v: boolean) {
  if (!settings.value || settings.value.launchAtLogin === v) return
  const r = await jsb.invoke('settings:set', { launchAtLogin: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 屏蔽广告（specs/2026-12-15-ad-block.md）：切换后主进程重新加载页面，设置 modal 自动重新打开 ----
async function setAdBlock(v: boolean) {
  if (!settings.value || settings.value.adBlock === v) return
  const r = await jsb.invoke('settings:set', { adBlock: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 老板键（specs/2026-12-15-boss-key.md 第 9 节）----
const bossKey = computed<BossKeySettings>(() => settings.value?.bossKey ?? { enabled: true, accelerator: DEFAULT_BOSS_KEY })
/** 正在录制组合键：按键由主进程截获，结果用 boss-key:capture 推过来 */
const bossKeyRecording = ref(false)
/** 录制中已经按下的修饰键，或刚被拒绝的组合键 */
const bossKeyPartial = ref('')
const bossKeyRejected = ref(false)
const bossKeyError = ref('')
const bossKeyBusy = ref(false)
/** 设置里打开了，但组合键没有注册上（启动时被其它应用占用） */
const bossKeyInactive = computed(() => !!info.value && bossKey.value.enabled && !info.value.bossKeyActive && !bossKeyRecording.value)
const bossKeyText = computed(() => {
  if (!bossKeyRecording.value) return displayAccelerator(bossKey.value.accelerator, api.platform)
  const partial = displayAccelerator(bossKeyPartial.value, api.platform)
  if (!partial) return t('bossKeyRecording')
  return bossKeyRejected.value ? partial : `${partial}…`
})
const bossKeyErrorText = (key: MessageKey) => t(key, { mods: primaryModifierHint(api.platform) })

function beginBossKeyRecording() {
  if (bossKeyRecording.value || !bossKey.value.enabled) return
  bossKeyError.value = ''
  bossKeyPartial.value = ''
  bossKeyRejected.value = false
  bossKeyRecording.value = true
  jsb.send('boss-key:record', true)
}

function cancelBossKeyRecording() {
  if (!bossKeyRecording.value) return
  bossKeyRecording.value = false
  jsb.send('boss-key:record', false)
}

async function onBossKeyCapture(c: BossKeyCapture) {
  if (c.state === 'pending') {
    // 开始录制时主进程推一次空的 pending；之后按下修饰键就是新的一次尝试：清掉上一次的错误
    bossKeyRecording.value = true
    bossKeyPartial.value = c.accelerator
    bossKeyRejected.value = false
    bossKeyError.value = ''
    return
  }
  if (c.state === 'invalid') {
    bossKeyPartial.value = c.accelerator
    bossKeyRejected.value = true
    bossKeyError.value = bossKeyErrorText(c.error)
    return
  }
  // done、cancel：主进程已经结束录制
  bossKeyRecording.value = false
  bossKeyPartial.value = ''
  bossKeyRejected.value = false
  if (c.state === 'done') await saveBossKey({ accelerator: c.accelerator })
}

/** 主进程先按新设置注册，注册不上时不保存并返回原因（boss-key 9.4） */
async function saveBossKey(patch: Partial<BossKeySettings>) {
  bossKeyBusy.value = true
  try {
    const r = await jsb.invoke('settings:set', { bossKey: patch })
    if (r.ok) {
      applySettings(r.settings)
      bossKeyError.value = ''
    } else bossKeyError.value = bossKeyErrorText(r.error)
    info.value = await jsb.invoke('app:info')
  } finally {
    bossKeyBusy.value = false
  }
}

async function setBossKeyEnabled(e: Event) {
  const input = e.target as HTMLInputElement
  cancelBossKeyRecording()
  await saveBossKey({ enabled: input.checked })
  // 打开时注册失败，设置没有变：开关拨回去
  input.checked = bossKey.value.enabled
}

// 切换分组时取消录制
watch(tab, () => cancelBossKeyRecording())

// ---- 手柄（specs/2026-12-17-gamepad.md 第 12 节）----
const gamepad = computed<GamepadSettings>(() => settings.value?.gamepad ?? { enabled: true, confirm: 'south' })
async function setGamepad(patch: Partial<GamepadSettings>) {
  const r = await jsb.invoke('settings:set', { gamepad: patch })
  if (r.ok) applySettings(r.settings)
}
/** 已连接的手柄：打开时读一次，之后在连上 / 断开时刷新，不轮询。Chromium 在按键之前不暴露手柄（12.2） */
const pads = ref<{ index: number; id: string; standard: boolean }[]>([])
function readPads() {
  try {
    pads.value = [...navigator.getGamepads()]
      .filter((g): g is Gamepad => !!g && g.connected)
      .map((g) => ({ index: g.index, id: g.id, standard: g.mapping === 'standard' }))
  } catch {
    pads.value = []
  }
}
readPads()
for (const type of ['gamepadconnected', 'gamepaddisconnected'] as const) {
  window.addEventListener(type, readPads)
  offs.push(() => window.removeEventListener(type, readPads))
}
/** 按键说明：A / B 随确认键对调，PlayStation、Switch 手柄也用 Xbox 的标注 */
const gamepadKeys = computed<ShortcutItem[]>(() => {
  const [ok, back] = gamepad.value.confirm === 'south' ? ['A', 'B'] : ['B', 'A']
  return [
    { label: t('gamepadDoMove'), keys: [t('gamepadKeyMove')] },
    { label: t('gamepadDoConfirm'), keys: [ok] },
    { label: t('gamepadDoBack'), keys: [back] },
    { label: t('gamepadDoMenu'), keys: [t('gamepadKeyMenu')] },
    { label: t('gamepadDoSwitch'), keys: [t('gamepadKeySelect')] },
    { label: t('gamepadDoScroll'), keys: [t('gamepadKeyRightStick')] },
    { label: t('gamepadDoXY'), keys: ['X', 'Y'] },
    { label: t('gamepadDoTriggers'), keys: ['LT', 'RT'] },
    { label: t('gamepadDoBumpers'), keys: ['LB', 'RB'] },
  ]
})

// ---- 图形选项 ----
async function setDisableGpu(v: boolean) {
  if (!settings.value || settings.value.disableGpu === v) return
  const r = await jsb.invoke('settings:set', { disableGpu: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 开发 ----
async function setDevMode(v: boolean) {
  if (!settings.value || settings.value.devMode === v) return
  const r = await jsb.invoke('settings:set', { devMode: v })
  if (r.ok) applySettings(r.settings)
}

async function openFolder(folder: AppFolder) {
  folderError.value = ''
  const r = await jsb.invoke('app:open-folder', { folder })
  if (!r.ok) folderError.value = t('openFolderFailed', { error: r.error })
}

// ---- 语言 ----
async function setLanguage(v: string) {
  if (!isLanguage(v) || !settings.value || settings.value.language === v) return
  const r = await jsb.invoke('settings:set', { language: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 代理 ----
function setProxyMode(mode: ProxyMode) {
  proxyMode.value = mode
  proxyError.value = ''
  proxySaved.value = false
}

async function saveProxy() {
  proxyError.value = ''
  proxySaved.value = false
  if (proxyMode.value === 'custom' && !isValidProxyUrl(proxyUrl.value)) {
    proxyError.value = t('invalidProxy')
    return
  }
  const r = await jsb.invoke('settings:set', { proxy: { mode: proxyMode.value, url: proxyUrl.value.trim() } })
  if (r.ok) {
    applySettings(r.settings)
    proxySaved.value = true
  } else proxyError.value = t(r.error)
}

// ---- 账号 ----
/** 某种登录方式正在进行（等待浏览器登录 / 验证并写入） */
function taskBusy(source: AccountTaskSource) {
  const task = account.value?.task
  return task?.source === source && (task.state === 'waiting' || task.state === 'syncing')
}
const browserBusy = computed(() => taskBusy('browser'))
const cookieBusy = computed(() => taskBusy('cookie'))
const accountBusy = computed(() => browserBusy.value || cookieBusy.value)

/** 显示在对应登录方式下面的进度 / 结果 */
function taskText(source: AccountTaskSource) {
  const task = account.value?.task
  if (!task || task.source !== source || !task.message) return ''
  return t(task.message, task.params)
}
const taskClass = computed(() => (account.value?.task.state === 'error' ? 'error' : 'status'))

/** 默认登录方式：关闭设置，打开独立登录窗口 */
function signIn() {
  api.close()
  void jsb.invoke('account:sign-in')
}

function browserLogin() {
  void jsb.invoke('account:browser-login')
}

function cancelBrowserLogin() {
  void jsb.invoke('account:browser-login-cancel')
}

async function importCookies() {
  if (!cookieText.value.trim() || accountBusy.value) return
  const task = await jsb.invoke('account:import-cookies', { header: cookieText.value })
  if (task.state === 'success') closeCookiePanel()
}

function closeCookiePanel() {
  cookieOpen.value = false
  cookieText.value = ''
}

async function signOut() {
  confirmSignOut.value = false
  await jsb.invoke('account:sign-out')
}

// ---- 关于 ----
async function checkUpdate() {
  update.value = { state: 'checking' }
  update.value = await jsb.invoke('app:check-update')
}

const updateText = computed(() => {
  const u = update.value
  switch (u.state) {
    case 'idle':
      return ''
    case 'disabled':
      return u.message || t('updateDisabled')
    case 'checking':
      return t('checking')
    case 'available':
    case 'downloading':
      return t('downloadingVersion', { version: u.version ?? '' })
    case 'downloaded':
      return t('downloadedVersion', { version: u.version ?? '' })
    case 'not-available':
      return t('upToDate')
    case 'error':
      return t('updateFailed', { error: u.message ?? t('unknownError') })
    default:
      return ''
  }
})

function restartApp() {
  void jsb.invoke('app:restart').catch(() => {})
}

function openLink(url: string) {
  void jsb.invoke('app:open-external', { url })
}

// ---- 下载（specs/2026-12-17-download-videos.md 9.3）----
const storage = ref<DownloadStorage | null>(null)
const components = ref<ComponentsState | null>(null)
const componentsBusy = ref(false)
const downloadError = ref('')
let storageTimer = 0

async function refreshDownload() {
  const [st, c] = await Promise.all([jsb.invoke('download:storage').catch(() => null), jsb.invoke('download:components').catch(() => null)])
  storage.value = st
  components.value = c
}
/** 任务列表变化（完成、删除）时更新"已下载的视频"一行，合并 1s 内的多次推送 */
function refreshStorageSoon() {
  if (tab.value !== 'download') return
  window.clearTimeout(storageTimer)
  storageTimer = window.setTimeout(() => {
    void jsb
      .invoke('download:storage')
      .then((v) => (storage.value = v))
      .catch(() => {})
  }, 1000)
}
watch(tab, (v) => {
  if (v === 'download') void refreshDownload()
})
if (tab.value === 'download') void refreshDownload()

async function setDownload(patch: { quality?: DownloadQuality; concurrency?: 1 | 2 | 3; useAccount?: boolean; notify?: boolean }) {
  downloadError.value = ''
  const r = await jsb.invoke('settings:set', { download: patch })
  if (r.ok) applySettings(r.settings)
  else downloadError.value = t(r.error)
}
async function resetDownloadDir() {
  await jsb.invoke('download:reset-dir')
  await refreshDownload()
}
async function chooseDownloadDir() {
  const r = await jsb.invoke('download:choose-dir')
  if (r.ok) await refreshDownload()
}
function openDownloadsPage() {
  jsb.send('download:open-page', { entry: 'settings' })
  api.close()
}
async function checkComponents(force: boolean) {
  componentsBusy.value = true
  downloadError.value = ''
  try {
    components.value = await jsb.invoke('download:check-components', { force })
    // 有 failure 时由下面的详细原因显示；这里只兜住没有详细信息的旧状态
    if (components.value.error && !components.value.failure) downloadError.value = t('downloadComponentsFailed')
  } finally {
    componentsBusy.value = false
  }
}
const componentsText = computed(() => {
  const c = components.value
  if (!c) return ''
  if (c.status === 'ready') {
    const v = c.versions
    return t('downloadComponentsVersions', { ytdlp: v['yt-dlp'] ?? '-', ffmpeg: v.ffmpeg ?? '-' })
  }
  if (c.status === 'installing') return t('downloadComponentsInstalling', { pct: Math.floor((c.progress ?? 0) * 100) })
  if (c.status === 'unsupported') return t('downloadUnsupported')
  return t('downloadComponentsNotInstalled')
})
/** 组件的安装目录和下载地址（download 9.3）：装好的显示安装目录（点击打开）和当时的下载地址，没装的显示这次会下载的地址 */
const componentDetails = computed(() => {
  const d = components.value?.details ?? {}
  const rows: { name: ComponentName; label: string; version?: string; path?: string; urls: string[] }[] = []
  for (const [name, label] of [['yt-dlp', 'yt-dlp'], ['ffmpeg', 'FFmpeg']] as const) {
    const x = d[name]
    if (x && (x.path || x.urls.length)) rows.push({ name, label, ...x })
  }
  return rows
})
function openComponentDir(name: ComponentName) {
  void jsb.invoke('download:open-component-dir', { name })
}
const componentLabels: Record<ComponentName, string> = { 'yt-dlp': 'yt-dlp', ffmpeg: 'FFmpeg' }
const failureText: Record<ComponentsError, MessageKey> = {
  network: 'downloadComponentsFailureNetwork',
  verify: 'downloadComponentsFailureVerify',
  download: 'downloadComponentsFailureDownload',
  selftest: 'downloadComponentsFailureSelftest',
}
const componentFailure = computed(() => components.value?.failure)
const manualHints = computed(() => components.value?.manual ?? [])
/** 手动下载（download 6.4）：在系统默认浏览器打开发布页，用户自己下载 zip */
function openComponentPage(name: ComponentName) {
  void jsb.invoke('download:open-component-page', { name })
}
/** 手动下载：选本地 zip，主进程按上游 SHA-256 校验后安装；进度和结果由 download:components-state 推送 */
async function importComponent(name: ComponentName) {
  if (componentsBusy.value) return
  componentsBusy.value = true
  downloadError.value = ''
  try {
    await jsb.invoke('download:import-component', { name }).catch(() => ({ ok: false }))
    components.value = await jsb.invoke('download:components').catch(() => components.value)
  } finally {
    componentsBusy.value = false
  }
}

const componentsChecked = computed(() => {
  const at = components.value?.lastCheck
  if (!at) return ''
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return t('downloadComponentsChecked', { time: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` })
})
</script>

<template>
  <div class="mask" @mousedown.self="api.close()">
    <div
      class="dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ytdc-st-title"
      @pointerdown="onDialogPointerDown"
      @scroll.capture.passive="updateConfirmSideSoon"
    >
      <header class="head">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path
                d="M21.6 7.2a2.8 2.8 0 0 0-2-2C17.9 4.8 12 4.8 12 4.8s-5.9 0-7.6.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2 12a29 29 0 0 0 .4 4.8 2.8 2.8 0 0 0 2 2c1.7.4 7.6.4 7.6.4s5.9 0 7.6-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22 12a29 29 0 0 0-.4-4.8ZM9.8 15.3V8.7l6.3 3.3-6.3 3.3Z"
              />
            </svg>
          </span>
          <div class="brand-text">
            <h2 id="ytdc-st-title">{{ t('settingsTitle') }}</h2>
            <p>{{ subtitle }}</p>
          </div>
        </div>
        <button class="icon-btn" type="button" :title="t('close')" :aria-label="t('close')" @click="api.close()">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
            />
          </svg>
        </button>
      </header>

      <div class="body">
        <nav class="tabs" role="tablist" aria-orientation="vertical" :aria-label="t('settingsSections')">
          <button
            v-for="tabDef in tabs"
            :key="tabDef.id"
            type="button"
            role="tab"
            class="tab"
            :class="{ active: tab === tabDef.id }"
            :aria-selected="tab === tabDef.id"
            :data-autofocus="tabDef.id === 'general' ? '' : undefined"
            @click="tab = tabDef.id"
          >
            <span class="tab-icon" aria-hidden="true">
              <svg v-if="tabDef.id === 'general'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2" />
                <circle cx="8" cy="17" r="2" />
              </svg>
              <svg v-else-if="tabDef.id === 'account'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="12" cy="8" r="4" />
                <path d="M4.5 20c1.4-3.3 4.2-5 7.5-5s6.1 1.7 7.5 5" />
              </svg>
              <svg v-else-if="tabDef.id === 'developer'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />
              </svg>
              <svg v-else-if="tabDef.id === 'window'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 9h18M8 9v11" />
              </svg>
              <svg v-else-if="tabDef.id === 'network'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z" />
              </svg>
              <svg v-else-if="tabDef.id === 'download'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14" />
              </svg>
              <svg v-else-if="tabDef.id === 'shortcuts'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="6" width="18" height="12" rx="2" />
                <path d="M7 10h1M11 10h1M15 10h1M19 10h1M7 14h10" />
              </svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5" />
                <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
              </svg>
            </span>
            {{ t(tabDef.label) }}
            <!-- 增量包下载好、下次启动生效时（docs/updater-patch.md），和 header 设置按钮上的小红点一起显示 -->
            <span v-if="tabDef.id === 'about' && patch.ready" class="tab-badge" role="img" :aria-label="t('patchReady')"></span>
          </button>
          <div class="tabs-foot"><span class="dot on"></span>{{ t('applied') }}</div>
        </nav>

        <!-- 通用 -->
        <section v-if="tab === 'general'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('language') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('clientLanguage') }}</span>
                <span class="row-desc">{{ t('languageReload') }}</span>
              </div>
              <select
                class="select"
                :value="settings?.language ?? 'zh'"
                :aria-label="t('clientLanguage')"
                @change="setLanguage(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="l in LANGUAGES" :key="l.id" :value="l.id">{{ t(l.labelKey) }}</option>
              </select>
            </div>
          </section>

          <section class="section">
            <h3>{{ t('startup') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('launchAtLogin') }}</span>
                <span class="row-desc">{{ t('launchAtLoginDesc') }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.launchAtLogin ?? false"
                  @change="setLaunchAtLogin(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('whenClosingMain') }}</span>
                <span class="row-desc">{{ t('whenClosingMainDesc') }}</span>
              </div>
              <select
                class="select"
                :value="settings?.closeMainWindow ?? 'tray'"
                :aria-label="t('whenClosingMain')"
                @change="setCloseMain(($event.target as HTMLSelectElement).value)"
              >
                <option value="tray">{{ t('hideToTray') }}</option>
                <option value="quit">{{ t('quitClient') }}</option>
              </select>
            </div>
          </section>

          <section class="section">
            <h3>{{ t('adBlockSection') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('adBlock') }}</span>
                <span class="row-desc">{{ t('adBlockDesc') }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.adBlock ?? true"
                  @change="setAdBlock(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
          </section>

          <section class="section">
            <h3>{{ t('graphics') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('disableGpu') }}</span>
                <span class="row-desc">{{ t('disableGpuDesc') }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.disableGpu ?? false"
                  @change="setDisableGpu(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
          </section>

        </section>

        <!-- 账号 -->
        <section v-else-if="tab === 'account'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('accountSection') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title account-status">
                  <span class="dot" :class="{ on: account?.signedIn }" aria-hidden="true"></span>
                  {{ t(account?.signedIn ? 'accountStatusSignedIn' : 'accountStatusSignedOut') }}
                </span>
                <span class="row-desc">{{ t(account?.signedIn ? 'accountSignedInDesc' : 'accountSignedOutDesc') }}</span>
              </div>
              <button
                v-if="account?.signedIn"
                type="button"
                class="btn secondary"
                :disabled="accountBusy"
                @click="confirmSignOut = true"
              >
                {{ t('signOut') }}
              </button>
              <button v-else type="button" class="btn primary" :disabled="!account || accountBusy" @click="signIn()">
                {{ t('signIn') }}
              </button>
            </div>
            <div v-if="confirmSignOut" class="confirm" role="alertdialog" :aria-label="t('signOut')">
              <span>{{ t('signOutConfirm') }}</span>
              <span class="confirm-actions">
                <button type="button" class="btn secondary" @click="confirmSignOut = false">{{ t('cancel') }}</button>
                <button type="button" class="btn primary" @click="signOut()">{{ t('signOut') }}</button>
              </span>
            </div>
          </section>

          <section class="section">
            <h3>{{ t('otherSigninMethods') }}</h3>
            <p class="note">{{ t('otherSigninNote') }}</p>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('browserSignin') }}</span>
                <span class="row-desc">
                  {{ account?.browser ? t('browserSigninDesc', { browser: account.browser }) : t('browserSigninNoBrowser') }}
                </span>
              </div>
              <button
                v-if="browserBusy"
                type="button"
                class="btn secondary"
                :disabled="account?.task.state === 'syncing'"
                @click="cancelBrowserLogin()"
              >
                {{ t('cancel') }}
              </button>
              <button v-else-if="account?.browser" type="button" class="btn secondary" :disabled="cookieBusy" @click="browserLogin()">
                {{ t('signInWithBrowser', { browser: account.browser }) }}
              </button>
              <button v-else type="button" class="btn secondary" @click="openLink('https://www.google.com/chrome/')">
                {{ t('downloadChrome') }}
              </button>
            </div>
            <p v-if="taskText('browser')" :class="taskClass" role="status">{{ taskText('browser') }}</p>

            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('cookieSignin') }}</span>
                <span class="row-desc">{{ t('cookieSigninDesc') }}</span>
              </div>
              <button v-if="!cookieOpen" type="button" class="btn secondary" :disabled="browserBusy" @click="cookieOpen = true">
                {{ t('cookieSignin') }}
              </button>
            </div>
            <div v-if="cookieOpen" class="cookie-panel">
              <ol class="steps">
                <li>{{ t('cookieStep1') }}</li>
                <li>{{ t('cookieStep2') }}</li>
                <li>{{ t('cookieStep3') }}</li>
              </ol>
              <textarea
                v-model="cookieText"
                class="textarea"
                rows="5"
                spellcheck="false"
                autocomplete="off"
                placeholder="SID=…; HSID=…; SSID=…; SAPISID=…; LOGIN_INFO=…"
                :aria-label="t('cookieSignin')"
              ></textarea>
              <p class="fineprint">{{ t('cookieWarning') }}</p>
              <div class="cookie-actions">
                <button type="button" class="btn secondary" :disabled="cookieBusy" @click="closeCookiePanel()">{{ t('cancel') }}</button>
                <button
                  type="button"
                  class="btn primary"
                  :disabled="accountBusy || !cookieText.trim()"
                  @click="importCookies()"
                >
                  {{ cookieBusy ? t('importing') : t('importCookie') }}
                </button>
              </div>
            </div>
            <p v-if="taskText('cookie')" :class="taskClass" role="status">{{ taskText('cookie') }}</p>
          </section>
        </section>

        <!-- 开发 -->
        <section v-else-if="tab === 'developer'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('devTools') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('devMode') }}</span>
                <span class="row-desc">{{ t('devModeDesc', { keys: devToolsKeys }) }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.devMode ?? false"
                  @change="setDevMode(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
          </section>

          <section class="section">
            <h3>{{ t('dataFolders') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('userDataFolder') }}</span>
                <span class="row-desc">{{ t('userDataFolderDesc') }}</span>
              </div>
              <button type="button" class="btn secondary" @click="openFolder('userData')">{{ t('openFolder') }}</button>
            </div>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('logFolder') }}</span>
                <span class="row-desc">{{ t('logFolderDesc') }}</span>
              </div>
              <button type="button" class="btn secondary" @click="openFolder('logs')">{{ t('openFolder') }}</button>
            </div>
            <p v-if="folderError" class="error">{{ folderError }}</p>
          </section>
        </section>

        <!-- 外观 -->
        <section v-else-if="tab === 'window'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('theme') }}</h3>
            <div class="setting-block">
              <div class="row-text">
                <span class="row-title">{{ t('mainTheme') }}</span>
                <span class="row-desc">{{ t('mainThemeDesc') }}</span>
              </div>
              <div class="theme-grid" role="radiogroup" :aria-label="t('mainTheme')">
              <label class="theme-card" :class="{ selected: settings?.mainTheme === 'light' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="light"
                  :checked="settings?.mainTheme === 'light'"
                  @change="setMainTheme('light')"
                />
                <span class="theme-preview light" aria-hidden="true">
                  <span class="tp-side"></span>
                  <span class="tp-main">
                    <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                  </span>
                </span>
                <span class="theme-name">{{ t('light') }}</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              <label class="theme-card" :class="{ selected: settings?.mainTheme === 'dark' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="dark"
                  :checked="settings?.mainTheme === 'dark'"
                  @change="setMainTheme('dark')"
                />
                <span class="theme-preview dark" aria-hidden="true">
                  <span class="tp-side"></span>
                  <span class="tp-main">
                    <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                  </span>
                </span>
                <span class="theme-name">{{ t('dark') }}</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              <label class="theme-card" :class="{ selected: (settings?.mainTheme ?? 'system') === 'system' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="system"
                  :checked="(settings?.mainTheme ?? 'system') === 'system'"
                  @change="setMainTheme('system')"
                />
                <span class="theme-preview system" aria-hidden="true">
                  <span class="tp-half light">
                    <span class="tp-side"></span>
                    <span class="tp-main">
                      <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                    </span>
                  </span>
                  <span class="tp-half dark">
                    <span class="tp-side"></span>
                    <span class="tp-main">
                      <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                    </span>
                  </span>
                </span>
                <span class="theme-name">{{ t('followSystem') }}</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              </div>
            </div>

            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('playerWindowTheme') }}</span>
                <span class="row-desc">{{ t('playerWindowThemeDesc') }}</span>
              </div>
              <select
                class="select"
                :value="settings?.playerTheme ?? 'follow'"
                :aria-label="t('playerWindowTheme')"
                @change="onPlayerThemeChange"
              >
                <option value="follow">{{ t('followMainWindow') }}</option>
                <option value="light">{{ t('light') }}</option>
                <option value="dark">{{ t('dark') }}</option>
              </select>
            </div>
          </section>

          <section class="section">
            <h3>{{ t('window') }}</h3>
            <h4 class="sub-title">{{ t('windowMode') }}</h4>
            <p class="note">{{ t('windowModeNote') }}</p>
            <p v-if="switching" class="status">{{ t('switching') }}</p>
            <p v-if="modeError" class="error">{{ modeError }}</p>
            <div ref="modeGrid" class="mode-grid">
              <label
                class="mode-card"
                :class="{ selected: shownMode === 'single', disabled: switching, 'confirm-anchor': pendingMode === 'single' }"
              >
                <input
                  type="radio"
                  name="ytdc-mode"
                  value="single"
                  :checked="shownMode === 'single'"
                  :disabled="switching"
                  @change="chooseMode('single')"
                />
                <span class="mode-head">
                  <strong>{{ t('singleWindow') }}</strong>
                  <span class="check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                  </span>
                </span>
                <span class="mode-desc">{{ t('singleWindowDesc') }}</span>
              </label>
              <label
                class="mode-card"
                :class="{ selected: shownMode === 'multi', disabled: switching, 'confirm-anchor': pendingMode === 'multi' }"
              >
                <input
                  type="radio"
                  name="ytdc-mode"
                  value="multi"
                  :checked="shownMode === 'multi'"
                  :disabled="switching"
                  @change="chooseMode('multi')"
                />
                <span class="mode-head">
                  <strong>{{ t('multiWindow') }}</strong>
                  <span class="check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                  </span>
                </span>
                <span class="mode-desc">{{ t('multiWindowDesc') }}</span>
              </label>
            </div>
            <div
              ref="modeConfirm"
              popover="manual"
              class="mode-confirm"
              :data-side="modeConfirmSide"
              role="alertdialog"
              :aria-label="t('confirmSwitch')"
              @toggle="onModeConfirmToggle"
            >
              <p>{{ t('switchConfirm') }}</p>
              <div class="mode-confirm-actions">
                <button type="button" class="btn secondary" @click="pendingMode = null">{{ t('cancel') }}</button>
                <button ref="modeConfirmOk" type="button" class="btn primary" @click="pendingMode && doSwitch(pendingMode)">
                  {{ t('switch') }}
                </button>
              </div>
            </div>

            <div class="row zoom-row">
              <div class="row-text">
                <span class="row-title">{{ t('windowZoom') }}</span>
                <span class="row-desc">
                  {{ t('windowZoomDesc', { mod: isMacUi ? '⌘' : 'Ctrl' }) }} <strong>{{ t('zoomShortcutKeys') }}</strong>
                </span>
              </div>
              <div class="row-actions">
                <select
                  class="select"
                  :value="String(settings?.zoom ?? 100)"
                  :aria-label="t('windowZoom')"
                  @change="setZoom(Number(($event.target as HTMLSelectElement).value))"
                >
                  <option v-for="n in ZOOM_STEPS" :key="n" :value="String(n)">
                    {{ n }}%{{ n === 100 ? t('zoomDefaultSuffix') : '' }}
                  </option>
                </select>
                <button
                  type="button"
                  class="btn secondary"
                  :disabled="(settings?.zoom ?? 100) === 100"
                  @click="setZoom(100)"
                >
                  {{ t('resetZoom') }}
                </button>
              </div>
            </div>
          </section>

        </section>

        <!-- 网络 -->
        <section v-else-if="tab === 'network'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('proxy') }}</h3>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">{{ t('custom') }}</span>
                <span class="row-desc">{{ t('manualProxy') }}</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'custom'" @change="setProxyMode('custom')" />
            </label>
            <template v-if="proxyMode === 'custom'">
              <p class="note proxy-note">{{ t('proxyNote') }}</p>
              <div class="row row-sub">
                <input
                  v-model="proxyUrl"
                  class="input"
                  type="text"
                  spellcheck="false"
                  placeholder="http://127.0.0.1:7890"
                  :aria-label="t('customProxyAddress')"
                  @input="proxyError = ''"
                />
              </div>
              <p v-if="proxyError" class="error proxy-error">{{ proxyError }}</p>
            </template>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">{{ t('noProxy') }}</span>
                <span class="row-desc">{{ t('noProxyDesc') }}</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'direct'" @change="setProxyMode('direct')" />
            </label>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">{{ t('followSystem') }}</span>
                <span class="row-desc">{{ t('useSystemProxy') }}</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'system'" @change="setProxyMode('system')" />
            </label>
            <p v-if="proxySaved" class="status">{{ t('applied') }}</p>
            <div class="row-actions proxy-actions">
              <button type="button" class="btn" :class="proxyDirty ? 'primary' : 'secondary'" @click="saveProxy()">
                {{ t('apply') }}
              </button>
            </div>
          </section>
        </section>

        <!-- 下载（specs/2026-12-17-download-videos.md 9.3） -->
        <section v-else-if="tab === 'download'" class="panel" role="tabpanel">
          <!-- 已下载的视频放在最上面：从设置进下载管理是最常用的操作 -->
          <section class="section">
            <h3>{{ t('downloadLibrary') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('downloadDownloadedVideos') }}</span>
                <span class="row-desc">{{ t('downloadLibraryStats', { count: storage?.count ?? 0, size: formatBytes(storage?.usedBytes ?? 0) || '0 B' }) }}</span>
              </div>
              <button type="button" class="btn secondary btn-icon" @click="openDownloadsPage()">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path :d="ICONS.openInNew" fill="currentColor" /></svg>
                {{ t('downloadManager') }}
              </button>
            </div>
          </section>

          <section class="section">
            <h3>{{ t('downloadSection') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('downloadSaveLocation') }}</span>
                <span class="row-desc path"><bdi>{{ storage?.dirLabel ?? '' }}</bdi></span>
              </div>
              <span class="row-actions">
                <!-- 已经是默认目录（系统下载目录下的 youtube-desktop）时不显示 -->
                <button v-if="storage && !storage.isDefaultDir" type="button" class="btn secondary" @click="resetDownloadDir()">
                  {{ t('downloadResetDir') }}
                </button>
                <button type="button" class="btn secondary" @click="jsb.invoke('download:open-dir')">{{ t('openFolder') }}</button>
                <button type="button" class="btn secondary" @click="chooseDownloadDir()">{{ t('downloadChange') }}</button>
              </span>
            </div>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('downloadDefaultQuality') }}</span>
                <span class="row-desc">{{ t('downloadDefaultQualityDesc') }}</span>
              </div>
              <select
                class="select"
                :value="settings?.download.quality ?? '1080'"
                :aria-label="t('downloadDefaultQuality')"
                @change="setDownload({ quality: ($event.target as HTMLSelectElement).value as DownloadQuality })"
              >
                <option v-for="q in DOWNLOAD_QUALITIES" :key="q" :value="q">{{ qualityName(q) }}</option>
              </select>
            </div>
            <div class="row">
              <div class="row-text">
                <span class="row-title">{{ t('downloadConcurrency') }}</span>
                <span class="row-desc">{{ t('downloadConcurrencyDesc') }}</span>
              </div>
              <select
                class="select"
                :value="String(settings?.download.concurrency ?? 2)"
                :aria-label="t('downloadConcurrency')"
                @change="setDownload({ concurrency: Number(($event.target as HTMLSelectElement).value) as 1 | 2 | 3 })"
              >
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </select>
            </div>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('downloadNotify') }}</span>
                <span class="row-desc">{{ t('downloadNotifyDesc') }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.download.notify ?? true"
                  @change="setDownload({ notify: ($event.target as HTMLInputElement).checked })"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('downloadUseAccount') }}</span>
                <span class="row-desc">{{ t('downloadUseAccountDesc') }}</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.download.useAccount ?? false"
                  @change="setDownload({ useAccount: ($event.target as HTMLInputElement).checked })"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <!-- 用账号 Cookie 下载可能导致账号被临时或永久封禁（yt-dlp wiki），开关下方常驻显示（download 7.6） -->
            <p class="note">{{ t('downloadUseAccountRisk') }}</p>
          </section>

          <section class="section">
            <h3>{{ t('downloadComponents') }}</h3>
            <div class="row">
              <div class="row-text">
                <span class="row-title">yt-dlp · FFmpeg</span>
                <span class="row-desc">{{ componentsText }}<template v-if="componentsChecked"> · {{ componentsChecked }}</template></span>
              </div>
              <span class="row-actions">
                <button
                  type="button"
                  class="btn secondary"
                  :disabled="componentsBusy || components?.status === 'installing' || components?.updating"
                  @click="checkComponents(false)"
                >
                  {{ components?.status === 'ready' ? t('checkForUpdates') : t('downloadInstallComponents') }}
                </button>
                <button
                  v-if="components?.status === 'ready'"
                  type="button"
                  class="btn secondary"
                  :disabled="componentsBusy || components?.updating"
                  @click="checkComponents(true)"
                >
                  {{ t('downloadReinstall') }}
                </button>
              </span>
            </div>
            <!-- 最近一次失败的具体原因（download 6.4）：类别 + 组件/文件 + 具体原因 + 保留的续传进度 -->
            <div v-if="componentFailure && components?.status !== 'installing'" class="component-failure" role="alert">
              <div class="component-failure-title">
                {{ t('downloadComponentsFailureTitle') }} · {{ t(failureText[componentFailure.kind]) }}
              </div>
              <div v-if="componentFailure.component || componentFailure.file" class="component-failure-where">
                <template v-if="componentFailure.component">{{ componentLabels[componentFailure.component] }}</template>
                <template v-if="componentFailure.component && componentFailure.file"> · </template>
                <template v-if="componentFailure.file">{{ componentFailure.file }}</template>
              </div>
              <div class="component-failure-detail selectable">{{ componentFailure.detail }}</div>
              <div v-if="componentFailure.downloaded || componentFailure.attempts" class="component-failure-meta">
                <span v-if="componentFailure.downloaded">
                  {{ t('downloadComponentsFailureResume', { done: formatBytes(componentFailure.downloaded) }) }}
                </span>
                <span v-if="componentFailure.attempts">
                  {{ t('downloadComponentsFailureAttempts', { n: componentFailure.attempts }) }}
                </span>
              </div>
            </div>
            <!-- 每个组件的安装目录和下载地址；地址可以选中复制 -->
            <div v-if="componentDetails.length" class="components">
              <div v-for="c in componentDetails" :key="c.name" class="component">
                <div class="component-name">
                  {{ c.label }}<span v-if="c.version" class="component-version">{{ c.version }}</span>
                </div>
                <div v-if="c.path" class="component-line">
                  <span class="component-key">{{ t('downloadComponentLocal') }}</span>
                  <button type="button" class="component-value link-value" :title="t('openFolder')" @click="openComponentDir(c.name)">{{ c.path }}</button>
                </div>
                <div v-for="(u, i) in c.urls" :key="u" class="component-line">
                  <span class="component-key">{{ i === 0 ? t('downloadComponentSource') : '' }}</span>
                  <span class="component-value selectable">{{ u }}</span>
                </div>
              </div>
            </div>
            <!-- 手动下载（download 6.4）：打开发布页自己下载 zip，再选下载好的文件安装；地址由主进程按来源表生成 -->
            <div v-if="manualHints.length && components?.status !== 'unsupported'" class="components manual-download">
              <div class="component-name">{{ t('downloadComponentsManualTitle') }}</div>
              <p class="component-help">{{ t('downloadComponentsManualHelp') }}</p>
              <div v-for="h in manualHints" :key="h.name" class="component-line manual-line">
                <span class="component-key">{{ componentLabels[h.name] }}</span>
                <span class="component-value manual-value">
                  <span class="manual-files">{{ t('downloadComponentsManualFiles', { files: h.files.join(', ') }) }}</span>
                  <span class="manual-actions">
                    <button type="button" class="btn secondary" @click="openComponentPage(h.name)">
                      {{ t('downloadComponentsOpenPage') }}
                    </button>
                    <button
                      type="button"
                      class="btn secondary"
                      :disabled="componentsBusy || components?.status === 'installing' || components?.updating"
                      @click="importComponent(h.name)"
                    >
                      {{ t('downloadComponentsInstallLocal') }}
                    </button>
                  </span>
                </span>
              </div>
            </div>
            <!-- 第三方组件的许可（download 14）：独立程序，运行时下载，通过命令行调用 -->
            <p class="fineprint">{{ t('downloadComponentsLicense') }}</p>
            <p v-if="downloadError" class="error">{{ downloadError }}</p>
          </section>
        </section>

        <!-- 快捷键 -->
        <section v-else-if="tab === 'shortcuts'" class="panel" role="tabpanel">
          <section class="section">
            <h3>{{ t('globalShortcuts') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('bossKey') }}</span>
                <span class="row-desc">{{ t('bossKeyDesc') }}</span>
              </span>
              <span class="switch">
                <input type="checkbox" :checked="bossKey.enabled" :disabled="bossKeyBusy" @change="setBossKeyEnabled" />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <div class="row" :class="{ 'row-off': !bossKey.enabled }">
              <div class="row-text">
                <span class="row-title">{{ t('bossKeyShortcut') }}</span>
                <span class="row-desc">{{ t('bossKeyShortcutDesc') }}</span>
              </div>
              <div class="row-actions">
                <kbd class="hotkey" :class="{ recording: bossKeyRecording, rejected: bossKeyRejected }" aria-live="polite">{{ bossKeyText }}</kbd>
                <button v-if="bossKeyRecording" type="button" class="btn secondary" @click="cancelBossKeyRecording">{{ t('cancel') }}</button>
                <template v-else>
                  <button type="button" class="btn secondary" :disabled="!bossKey.enabled || bossKeyBusy" @click="beginBossKeyRecording">
                    {{ t('bossKeyChange') }}
                  </button>
                  <button
                    v-if="bossKey.accelerator !== DEFAULT_BOSS_KEY"
                    type="button"
                    class="btn secondary"
                    :disabled="!bossKey.enabled || bossKeyBusy"
                    @click="saveBossKey({ accelerator: DEFAULT_BOSS_KEY })"
                  >
                    {{ t('bossKeyReset') }}
                  </button>
                </template>
              </div>
            </div>
            <p v-if="bossKeyError" class="error" role="alert">{{ bossKeyError }}</p>
            <p v-else-if="bossKeyInactive" class="error" role="alert">{{ t('bossKeyInactive') }}</p>
            <p class="note">{{ t('bossKeyNote') }}</p>
          </section>
          <section class="section">
            <h3>{{ t('gamepad') }}</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">{{ t('gamepadEnabled') }}</span>
                <span class="row-desc">{{ t('gamepadEnabledDesc') }}</span>
              </span>
              <span class="switch">
                <input type="checkbox" :checked="gamepad.enabled" @change="setGamepad({ enabled: ($event.target as HTMLInputElement).checked })" />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <div class="gamepad-options" :class="{ 'row-off': !gamepad.enabled }" role="radiogroup" :aria-label="t('gamepadConfirm')">
              <label class="row radio-row">
                <span class="row-text">
                  <span class="row-title">{{ t('gamepadConfirmSouth') }}</span>
                </span>
                <input
                  class="radio-input"
                  type="radio"
                  name="ytdc-gamepad-confirm"
                  :checked="gamepad.confirm === 'south'"
                  :disabled="!gamepad.enabled"
                  @change="setGamepad({ confirm: 'south' })"
                />
              </label>
              <label class="row radio-row">
                <span class="row-text">
                  <span class="row-title">{{ t('gamepadConfirmEast') }}</span>
                </span>
                <input
                  class="radio-input"
                  type="radio"
                  name="ytdc-gamepad-confirm"
                  :checked="gamepad.confirm === 'east'"
                  :disabled="!gamepad.enabled"
                  @change="setGamepad({ confirm: 'east' })"
                />
              </label>
            </div>
            <div v-if="pads.length" class="row-title gamepad-pads-title">{{ t('gamepadConnected') }}</div>
            <div class="shortcut-list gamepad-pads">
              <div v-for="pad in pads" :key="pad.index" class="shortcut-row">
                <span class="shortcut-desc gamepad-id" :title="pad.id">{{ pad.id }}</span>
                <span class="gamepad-state" :class="{ bad: !pad.standard }">{{ pad.standard ? t('gamepadUsable') : t('gamepadUnsupported') }}</span>
              </div>
            </div>
            <p class="note">{{ t('gamepadNone') }}</p>
          </section>
          <section class="section" :class="{ 'row-off': !gamepad.enabled }">
            <h3>{{ t('gamepadButtons') }}</h3>
            <div class="shortcut-list">
              <div v-for="item in gamepadKeys" :key="item.label" class="shortcut-row">
                <span class="shortcut-desc">{{ item.label }}</span>
                <span class="shortcut-keys"><kbd v-for="key in item.keys" :key="key">{{ key }}</kbd></span>
              </div>
            </div>
            <p class="note">{{ t('gamepadNote') }}</p>
          </section>
          <section class="section">
            <h3>{{ t('mainShortcuts') }}</h3>
            <div class="shortcut-list">
              <div v-for="item in mainShortcuts" :key="item.label" class="shortcut-row">
                <span class="shortcut-desc">{{ item.label }}</span>
                <span class="shortcut-keys"><kbd v-for="key in item.keys" :key="key">{{ key }}</kbd></span>
              </div>
            </div>
          </section>
          <section class="section">
            <h3>{{ t('playerShortcuts') }}</h3>
            <div class="shortcut-list">
              <div v-for="item in playerShortcuts" :key="item.label" class="shortcut-row">
                <span class="shortcut-desc">{{ item.label }}</span>
                <span class="shortcut-keys"><kbd v-for="key in item.keys" :key="key">{{ key }}</kbd></span>
              </div>
            </div>
          </section>
          <p class="note">{{ t('shortcutNote') }}</p>
        </section>

        <!-- 关于 -->
        <section v-else class="panel" role="tabpanel">
          <div class="hero">
            <span class="hero-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z" /></svg>
            </span>
            <div class="hero-text">
              <h3>{{ info?.name ?? 'YouTube Desktop' }}</h3>
              <p>
                {{ t('version') }} {{ info?.version ?? '-' }}
                <a class="hero-link" href="#" @click.prevent="openLink('https://github.com/CN-Tower/youtube-desktop')">GitHub</a>
              </p>
              <p v-if="updateText" class="hero-status">{{ updateText }}</p>
              <p v-if="patch.ready" class="hero-status">{{ t('patchReadyVersion', { version: patch.version ?? '' }) }}</p>
            </div>
            <!-- 更新操作放在卡片右侧，状态文字在左侧版本号下面 -->
            <div class="hero-actions">
              <button type="button" class="btn secondary" :disabled="update.state === 'checking'" @click="checkUpdate()">{{ t('checkForUpdates') }}</button>
              <button v-if="update.state === 'downloaded'" type="button" class="btn primary" @click="jsb.invoke('app:install-update')">
                {{ t('restartAndUpdate') }}
              </button>
              <button v-if="patch.ready" type="button" class="btn primary" @click="restartApp()">{{ t('patchRestart') }}</button>
            </div>
          </div>
          <div class="meta-grid">
            <span>{{ t('version') }}</span><strong>{{ info?.version }}</strong>
            <span>Electron</span><strong>{{ info?.electron }}</strong>
            <span>Chromium</span><strong>{{ info?.chrome }}</strong>
            <span>{{ t('deviceId') }}</span><strong class="device-id">{{ info?.deviceId }}</strong>
          </div>
          <section class="section license-section">
            <h3>{{ t('licenses') }}</h3>
            <p class="note">
              {{
                t('licenseText')
              }}
              <a href="#" @click.prevent="openLink('https://github.com/electron/electron/blob/main/LICENSE')">{{ t('electronLicense') }}</a>
            </p>
            <p class="fineprint">{{ t('trademark') }}</p>
          </section>

          <section class="section">
            <h3>{{ t('disclaimer') }}</h3>
            <div class="note disclaimer">
              <ul>
                <li>{{ t('disclaimerLicense') }}</li>
                <li>{{ t('disclaimerCopyright') }}</li>
                <li>{{ t('disclaimerRisk') }}</li>
                <li>
                  {{ t('disclaimerContact') }}
                  <a href="#" @click.prevent="openLink('mailto:cntower001@qq.com')">cntower001@qq.com</a>
                </li>
              </ul>
            </div>
          </section>
        </section>
      </div>

      <footer class="footer">
        <span class="footer-hint">{{ t(footerHint) }}</span>
        <div class="footer-actions">
          <button v-if="needsRestart" type="button" class="btn secondary" :title="t('restartAppTitle')" @click="restartApp()">{{ t('restartApp') }}</button>
          <button type="button" class="btn primary" @click="api.close()">{{ t('done') }}</button>
        </div>
      </footer>
    </div>
  </div>
</template>

import { mkdir } from 'node:fs/promises'
import { app, BrowserWindow, ipcMain, nativeTheme, protocol, shell, systemPreferences, type WebContents } from 'electron'
import type { AdblockConfig } from '../shared/adblock'
import { ADBLOCK_CHANNEL, LANGUAGE_CHANNEL, THEME_CHANNEL, ZOOM_CHANNEL, type AppInfo, type Role, type SettingsSetResult, type SettingsTab } from '../shared/ipc'
import type { Language } from '../shared/i18n'
import { applySettingsPatch } from '../shared/settings'
import { classify, externalRedirectTarget, isShortsUrl, YOUTUBE_HOME } from '../shared/urls'
import { frontRole, nextWindow } from '../shared/window-switch'
import { AccountService } from './account'
import { applyAdblockNetwork } from './adblock'
import { initAnalytics, retryAnalytics, track } from './analytics'
import { appState } from './app-state'
import { configureLoginItem } from './autostart'
import { applyBossKey, initBossKey, isBossKeyActive, startBossKeyRecording, stopBossKeyRecording } from './boss-key'
import { attachDevToolsShortcut, initDevMode, isDevModeApplied } from './devtools'
import { DownloadService, registerDownloadIpc } from './download'
import { MEDIA_SCHEME_PRIVILEGES } from './download/media-protocol'
import type { DownloadsPageEntry } from '../shared/download'
import { INACTIVE, IS_DEV, IS_MAC, IS_WIN, UI_PLATFORM } from './env'
import { handleGamepadInput, initGamepad, refreshGamepad } from './gamepad'
import { onInvoke, onSend, push, roleOf } from './ipc-router'
import { initLog, log, logDir } from './log'
import { buildMenu, setOpenDownloadsHandler } from './menu'
import { openExternal } from './nav-guard'
import { syncPlayerSession } from './player-session'
import { applyLanguageCookie, applyProxy, applySessionLanguage, effectiveProxy, playerSession, setupSession, setupUserAgent, youtubeSession } from './session'
import { settings } from './settings'
import { applyThemeCookie, effectivePlayerTheme, initTheme, resolveMainTheme, setCurrentTheme, themeBackground } from './theme'
import { destroyTray, ensureTray, refreshTray } from './tray'
import { deviceId, patchStatus, startPatchUpdater, takePatchApplied } from './update'
import { checkForUpdates, installUpdate, startUpdater } from './updater'
import { BrowserManager } from './windows/browser-host'
import { openLoginWindow, setLoginBrowserHandler, setLoginFallback } from './windows/login-window'
import {
  applyZoomToMainWindow,
  createMainWindow,
  getMainWindow,
  type MainWindowHooks,
  loadInMain,
  mainContents,
  reloadMain,
  reloadMainForSettings,
  showMainWindow,
} from './windows/main-window'
import { PlayerManager } from './windows/player-host'
import { initZoom, onZoomApplied, zoomPercent } from './zoom'

// 开发时可以用 YTDC_USER_DATA 指定独立的数据目录（测试、并行调试用）
if (IS_DEV && process.env.YTDC_USER_DATA) app.setPath('userData', process.env.YTDC_USER_DATA)
// 开发时可以用 YTDC_DEBUG_PORT 打开 Chromium 远程调试端口（只监听 127.0.0.1），自动化验证用
if (IS_DEV && process.env.YTDC_DEBUG_PORT) app.commandLine.appendSwitch('remote-debugging-port', process.env.YTDC_DEBUG_PORT)
// 后台测试实例的窗口通常被别的窗口挡住，不让 Chromium 因遮挡停止渲染，截图和页面状态才准确
if (INACTIVE) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
}
// Windows 上 Chromium 的原生窗口遮挡检测会把被别的窗口完全盖住的窗口当成后台：渲染停止、JS 节流，
// 页面停在只渲染了一半的状态（筛选条只剩骨架、左侧导航 / 通知等没画出来），窗口露出来也不一定马上
// 补全，要切到别的窗口再回来才重绘（2026-12 用户反馈）。桌面客户端被盖住时也保持页面完整渲染，所以
// Windows 上始终关掉遮挡检测和遮挡后的后台化（INACTIVE 对其它平台做的是同样两件事）。
if (IS_WIN) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
  appendDisabledFeatures(['CalculateNativeWinOcclusion'])
}

/** 追加 disable-features，保留 Electron / 启动参数里已有的项（appendSwitch 会整个覆盖原来的值） */
function appendDisabledFeatures(features: string[]) {
  const disabled = app.commandLine.getSwitchValue('disable-features').split(',').filter(Boolean)
  for (const feature of features) if (!disabled.includes(feature)) disabled.push(feature)
  app.commandLine.appendSwitch('disable-features', disabled.join(','))
}

initLog()

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

setupUserAgent()

// 自定义协议必须在 app ready 之前登记，而且整个应用只能调用一次：以后新增的协议加到这同一个调用里（download 11.2）
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES])

// 图形选项：禁用 GPU 加速必须在 app ready 之前调用；开发模式也只在启动时读取（docs 17.10）。
// 读取失败时保持默认（启用 GPU 加速、关闭开发模式）
let disableGpuApplied = false
try {
  const s = settings().get()
  disableGpuApplied = s.disableGpu
  if (disableGpuApplied) {
    app.disableHardwareAcceleration()
    log.info('[app] hardware acceleration disabled')
  }
  initDevMode(s.devMode)
  if (s.devMode) log.info('[app] developer mode on')
} catch (e) {
  log.warn('[app] read startup settings failed:', (e as Error).message)
}

let players: PlayerManager
let browsers: BrowserManager | null = null
let account: AccountService | null = null
let downloads: DownloadService | null = null
let mainHooks: MainWindowHooks | null = null

/** 下载管理 modal 已经在主页面上打开着（download:visible） */
let downloadsModalVisible = false
/** 主页面重新加载时（主题、语言切换）要重新打开的下载管理 modal，dom-ready 时补发 */
let reopenDownloads: { focus?: string } | null = null

/**
 * 打开下载管理（2026-12-17 起是主页面上的 modal，和设置 modal 一样挂在 YouTube 页面上，保留 YouTube 自己的 header）：
 * 单窗口模式下播放页铺满时先缩成悬浮窗，从播放页打开时多窗口把主窗口提到前面；盖在主窗口上的内置浏览器页先收起。
 * 主页面还在加载时推送可能丢失：和 openSettingsInMain 一样记下来，dom-ready 后补发，并短时间重试几次
 */
function openDownloads(focus: string | undefined, entry: DownloadsPageEntry) {
  track('open_downloads_page', { entry })
  const player = players?.current
  if (player && (player.mode === 'single' ? player.state.shown : entry === 'player')) player.goMain()
  browsers?.current.hideFromMain()
  showMainWindow()
  reopenDownloads = { focus }
  let tries = 0
  const send = () => {
    push(mainContents(), 'download:open', { focus })
    if (++tries < 3) {
      setTimeout(() => {
        if (!downloadsModalVisible) send()
      }, 300)
    }
  }
  send()
  setTimeout(() => mainContents()?.invalidate(), 120)
}

/** 启动参数、第二个实例的参数里的 YouTube 地址：视频交给播放页，其它在主窗口打开（docs 13.5） */
function handleArgv(argv: string[]) {
  for (const arg of argv) {
    if (!/^https?:\/\//i.test(arg)) continue
    const c = classify(arg)
    if (c.kind === 'video' && !isShortsUrl(c.url)) void players.current.open(c.url, { reason: 'argv' })
    else if (c.kind === 'site' || (c.kind === 'video' && isShortsUrl(c.url))) loadInMain(c.url)
    else if (c.kind === 'external' && /^https?:/i.test(c.url)) browsers?.current.open(c.url, 'argv')
  }
}

/** 主窗口关闭：macOS 隐藏（应用不退出）；Windows 按"关闭主窗口时"退出或最小化到托盘（docs 9.6、11.1） */
function onMainCloseRequest(): boolean {
  if (appState.quitting) return false
  browsers?.current.onMainWindowClose()
  players.current.onMainWindowClose()
  const win = getMainWindow()
  if (!win) return false
  if (settings().get().closeMainWindow === 'tray') {
    // 托盘图标创建失败时不隐藏窗口，避免窗口消失后找不到恢复入口
    if (!ensureTray()) return false
    if (win.isFullScreen()) {
      win.once('leave-full-screen', () => win.hide())
      win.setFullScreen(false)
    } else win.hide()
    return true
  }
  app.quit()
  return true
}

/**
 * B / Ctrl+Tab / 手柄选择键（docs 7.11）：按 主界面 → 播放页 → 内置浏览器 的顺序切到下一个打开着的页面。
 * 多窗口模式按收到按键的页面判断当前位置；单窗口模式三者叠在主窗口上，按最上面显示的是哪个判断
 * （悬浮窗里按键也算在主界面上，frontRole 和手柄判断响应页面共用，gamepad 6.1）。
 */
function switchWindow(sender: Role) {
  const player = players?.current
  const browser = browsers?.current
  if (!player) return
  const single = player.mode === 'single'
  const from: Role = single ? frontRole({ browser: !!browser?.isShownInMain(), player: player.state.shown }) : sender
  const to = nextWindow(from, { player: player.state.opened, browser: !!browser?.isOpen() })
  if (!to) return
  log.info(`[window] switch ${from} → ${to} (${player.mode})`)
  if (to === 'browser') {
    if (from === 'player') player.yieldFront()
    browser?.showPage()
  } else if (to === 'player') {
    // 单窗口模式：先收起盖在上面的浏览器页，再把悬浮窗恢复铺满
    browser?.hideFromMain()
    player.openPageFromMain()
  } else if (single) {
    // 先把播放页缩成悬浮窗（这时还被浏览器页盖着），再收起浏览器页，中间不会露出铺满的播放页
    if (player.state.shown) player.goMain()
    browser?.hideFromMain()
    showMainWindow()
  } else if (from === 'player') player.goMain()
  else showMainWindow()
}

/**
 * 最大化 / 退出最大化：Windows 三键的最大化按钮、G 键（docs 7.16）都走这里。
 * 单窗口模式下播放页、浏览器页都挂在主窗口上，作用于主窗口。
 * 全屏时不处理：最大化会和全屏状态打架。播放页所在窗口缩成小窗时不处理：小窗锁定了宽高比、
 * 强制置顶，最大化后再退出小窗，恢复的尺寸和置顶状态都会错（小窗只能按 S / Esc 退出）。
 */
function toggleMaximize(win: BrowserWindow | null) {
  if (!win || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return
  const player = players?.current
  if (player?.state.mini && player.hostWindow() === win) return
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
}

function closeMainWindowByUser() {
  getMainWindow()?.close()
}

/** 只记录路径，不记录查询参数 */
function safePath(url: string) {
  try {
    return new URL(url).pathname.slice(0, 80)
  } catch {
    return 'invalid'
  }
}

/**
 * macOS 双击标题栏：按系统设置"连按窗口标题栏以…"缩放或最小化（docs 7.6）。
 * Electron 45 内置的 Chromium（native_widget_mac_nswindow.mm）也会读取 AppleActionOnDoubleClick，
 * 拖拽区域上的双击可能已经由系统处理。为了不处理两次（缩放两次等于没变），页面报告双击后等 250ms：
 * 这段时间里窗口已经开始缩放或最小化，就认为系统处理了，不再重复。
 */
function titlebarDoubleClick(win: BrowserWindow | null) {
  if (!win || !IS_MAC) return
  let nativeHandled = false
  const mark = () => (nativeHandled = true)
  const events = ['resize', 'maximize', 'unmaximize', 'minimize'] as const
  for (const evt of events) win.on(evt as 'resize', mark)
  setTimeout(() => {
    if (win.isDestroyed()) return
    for (const evt of events) win.off(evt as 'resize', mark)
    const action = systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string')
    if (nativeHandled) return log.info('[window] titlebar dblclick handled natively')
    log.info(`[window] titlebar dblclick fallback, action=${action || 'default'}`)
    if (action === 'None') return
    if (action === 'Minimize') return win.minimize()
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  }, 250)
}

function setThemeBackground(wc: WebContents, host: BrowserWindow | null, theme: 'dark' | 'light') {
  if (host && host.webContents === wc) host.setBackgroundColor(themeBackground(theme))
}

/** 主界面主题：跟随系统、固定浅色 / 深色，控制主窗口页面、客户端 UI、窗口底色和本地页面 */
let lastMainTheme = 'light' as ReturnType<typeof resolveMainTheme>
let settingsModalVisible = false
let reopenSettingsTab: SettingsTab | null = null

/**
 * 显示主窗口并打开设置 modal。
 * 单窗口模式刚移除浏览器 / 播放视图，或主窗口刚从隐藏状态显示时，等 modal 挂载后再重绘一次，
 * 避免窗口停在旧画面 / 黑帧。
 */
function openSettingsInMain(tab: SettingsTab) {
  showMainWindow()
  // 主页面还在加载 / 正在换文档时推送可能丢失：记下待打开的 tab，dom-ready 后补发；
  // 同时短时间重试几次，覆盖页面已就绪但消息发早的情况。
  reopenSettingsTab = tab
  let tries = 0
  const send = () => {
    push(mainContents(), 'settings:open', { tab })
    tries++
    if (tries < 3) {
      setTimeout(() => {
        if (!settingsModalVisible) send()
      }, 300)
    }
  }
  send()
  setTimeout(() => mainContents()?.invalidate(), 120)
}

async function applyMainTheme() {
  const next = resolveMainTheme()
  if (next === lastMainTheme) return
  lastMainTheme = next
  setCurrentTheme(next)
  await applyThemeCookie(youtubeSession(), next)
  await youtubeSession().clearCache().catch(() => {})
  getMainWindow()?.setBackgroundColor(themeBackground(next))
  // 内置浏览器 header 使用播放窗口主题设置：跟随主窗口时跟着变，固定浅色 / 深色时不变
  browsers?.current.setTheme(effectivePlayerTheme())
  if (settingsModalVisible) reopenSettingsTab = 'window'
  if (downloadsModalVisible) reopenDownloads = {}
  reloadMainForSettings()
  if (settings().get().playerTheme === 'follow') void players?.current.reloadForTheme()
}

/** 语言切换：更新两个分区的 Accept-Language / PREF hl，然后刷新页面（不需要重启客户端） */
async function applyLanguage(language: Language) {
  applySessionLanguage(language)
  await applyLanguageCookie(youtubeSession(), language)
  await youtubeSession().clearCache().catch(() => {})
  await syncPlayerSession()
  await playerSession().clearCache().catch(() => {})
  buildMenu()
  refreshTray()
  if (settingsModalVisible) reopenSettingsTab = 'general'
  if (downloadsModalVisible) reopenDownloads = {}
  reloadMainForSettings()
  if (players.current.state.opened) void players.current.reloadForTheme()
}

/**
 * 广告屏蔽开关切换（ad-block 4.3）：页面里的 hook 和样式在加载时安装，装上后卸不掉，所以重新加载页面；
 * 播放页按原进度重新打开，设置 modal 重新打开到"通用"。
 */
function applyAdblock(enabled: boolean) {
  applyAdblockNetwork(enabled)
  if (settingsModalVisible) reopenSettingsTab = 'general'
  if (downloadsModalVisible) reopenDownloads = {}
  reloadMainForSettings()
  if (players.current.state.opened) void players.current.reloadForTheme()
}

/**
 * settings:set。老板键的开关或组合键变了时先按新设置注册全局快捷键，注册不上（被其它应用占用）就不保存，
 * 返回错误给设置页显示（boss-key 9.4）。其它字段直接交给 SettingsService
 */
function setSettings(patch: unknown): SettingsSetResult {
  const prev = settings().get()
  const preview = applySettingsPatch(prev, patch)
  if (!preview.ok) return preview
  const next = preview.settings.bossKey
  if (next.enabled !== prev.bossKey.enabled || next.accelerator !== prev.bossKey.accelerator) {
    const error = applyBossKey(next)
    if (error) return { ok: false, error }
  }
  return settings().set(patch)
}

function registerIpc() {
  // ---- 窗口 ----
  onSend('window:minimize', (_p, { host }) => host?.minimize())
  onSend('window:toggle-maximize', (_p, { host }) => toggleMaximize(host))
  onSend('window:close', (_p, { role }) => {
    if (role === 'player') players.current.handleWindowClose()
    else if (role === 'browser') browsers?.current.handleWindowClose()
    else closeMainWindowByUser()
  })
  onSend('window:titlebar-dblclick', (_p, { host }) => titlebarDoubleClick(host))
  // B / Ctrl+Tab：两边页面都发同一个通道，按调用方角色决定切换到哪边
  onSend('window:switch', (_p, { role }) => switchWindow(role))
  onSend('settings:visible', (v) => {
    settingsModalVisible = !!v
    if (!v) {
      // 关闭设置时还在录制老板键的组合键：结束录制，恢复注册
      stopBossKeyRecording()
      reopenSettingsTab = null
      account?.clearFinishedTask()
    }
    // modal 挂载后强制重绘一次：单窗口模式刚移除浏览器 / 播放视图，或主窗口刚从后台显示时，
    // 窗口可能停在旧画面 / 黑帧（docs 17.8）
    if (v) setTimeout(() => mainContents()?.invalidate(), 30)
  })
  // 下载管理 modal 打开 / 关闭：主页面因主题、语言等重新加载时重新打开它；打开时重新确认文件是否还在
  onSend('download:visible', (v) => {
    downloadsModalVisible = !!v
    // 打开了就不用再补发；用户关掉了也不要在下次重新加载时又打开
    reopenDownloads = null
    if (v) {
      void downloads?.onMainFocus()
      setTimeout(() => mainContents()?.invalidate(), 30)
    }
  })

  // ---- 主窗口导航 ----
  onSend('nav:back', (_p, { wc }) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack())
  onSend('nav:forward', (_p, { wc }) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward())
  onSend('nav:reload', (_p, { wc, role }) => {
    if (role === 'player') wc.reload()
    else reloadMain()
  })

  // ---- 视频与跳转：带 URL 的通道在主进程再分类一次（docs 6.3）----
  onSend('video:open', (p) => {
    const raw = String(p?.url ?? '')
    const c = classify(raw)
    if (c.kind !== 'video') return log.warn(`[ipc] video:open rejected non-video url (path ${safePath(raw)})`)
    void players.current.open(c.url, { reason: 'intercept' })
  })
  onSend('main:open-url', (p) => {
    const c = classify(String(p?.url ?? ''))
    // 播放页转来的站内 /redirect?q= 中转：站外目标直接交给内置浏览器
    const redirected = externalRedirectTarget(c.url)
    if (redirected) {
      browsers?.current.open(redirected, 'player-link')
      return
    }
    if (c.kind === 'site' || c.kind === 'login') loadInMain(c.url)
    else if (c.kind === 'video') void players.current.open(c.url, { reason: 'player-link' })
    else if (c.kind === 'external') {
      if (/^https?:/i.test(c.url)) browsers?.current.open(c.url, 'player-link')
      else openExternal(c.url)
    }
  })

  // 兜底（docs 17.8）：classify 没认出来的非应用页面（例如 404 页）已经在主窗口打开，
  // 地址取主窗口当前的地址（不用页面传来的），交给内置浏览器后主窗口退回。
  // 首页不处理：首页不是应用页面说明 YouTube 返回了错误页，退回首页会反复弹出浏览器
  onSend('main:non-app-page', (_p, { wc }) => {
    const url = wc.getURL()
    if (classify(url).kind !== 'site' || safePath(url) === '/') return
    log.warn(`[nav] fallback non-app page (path ${safePath(url)})`)
    browsers?.current.open(url, 'non-app-page')
    if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    else void wc.loadURL(YOUTUBE_HOME)
  })

  // ---- 播放页 ----
  onSend('player:go-main', () => players.current.goMain())
  onSend('player:toggle-pin', () => players.current.togglePin())
  onSend('player:enter-mini', () => void players.current.enterMini())
  onSend('player:exit-mini', () => void players.current.exitMini())
  onSend('player:toggle-mini', () => players.current.toggleMini())
  onSend('player:close', () => void players.current.closePage())
  onSend('player:open-page', () => players.current.openPageFromMain())
  onSend('player:restore', () => players.current.restore())
  onSend('player:open-settings', () => {
    players.current.goMain()
    openSettingsInMain('window')
  })
  onSend('player:float-exit-ready', () => players.current.floatExitReady())
  onSend('player:mini-exit-ready', () => players.current.miniExitReady())
  onSend('player:video-ratio', (ratio) => players.current.setVideoRatio(Number(ratio)))
  onSend('player:float-drag', (p) => {
    if (p && (p.phase === 'start' || p.phase === 'move' || p.phase === 'end')) players.current.floatDrag(p.phase)
  })
  onSend('player:bar-visible', (v) => players.current.setBarVisible(!!v))

  // ---- 内置浏览器 ----
  onSend('browser:go-main', () => browsers?.current.goMain())
  onSend('browser:back', () => browsers?.current.back())
  onSend('browser:forward', () => browsers?.current.forward())
  onSend('browser:reload', () => browsers?.current.reload())
  onSend('browser:close', () => void browsers?.current.closePage())
  onSend('browser:open-external', () => browsers?.current.openInDefaultBrowser())
  onSend('browser:open-settings', () => browsers?.current.openSettings())
  onSend('browser:open-page', () => browsers?.current.showPage())

  // ---- 其它 ----
  onSend('app:theme', (theme, { wc, host, role }) => {
    if (theme !== 'dark' && theme !== 'light') return
    if (role === 'main') {
      // YouTube 主页面主题：只记录、持久化；主界面底色和按钮颜色由 mainTheme 控制
      setCurrentTheme(theme)
    } else {
      // 播放页自己的主题：只更新播放页 / 播放视图的底色，不覆盖主窗口主题
      setThemeBackground(wc, host, theme)
      players.current.setTheme(theme)
    }
  })
  onSend('app:log', (p, { role }) => {
    if (!p || typeof p.message !== 'string') return
    const msg = `[page:${role}] ${p.message.slice(0, 500)}`
    if (p.level === 'error') log.error(msg)
    else if (p.level === 'warn') log.warn(msg)
    else log.info(msg)
  })

  // ---- 设置 ----
  onInvoke('settings:get', () => settings().get())
  onInvoke('settings:set', (patch) => setSettings(patch))
  // 设置页"修改"老板键：录制期间主进程截获主页面的按键，结果用 boss-key:capture 推回（boss-key 9.3）
  onSend('boss-key:record', (on, { wc }) => {
    if (on === true) startBossKeyRecording(wc)
    else stopBossKeyRecording()
  })
  onInvoke('window-mode:set', async (mode) => {
    const result = await players.switchMode(mode)
    if (result.ok) browsers?.switchMode(mode)
    return result
  })
  onInvoke('app:check-update', () => checkForUpdates())
  onInvoke('app:install-update', () => installUpdate())
  onInvoke('app:patch-status', () => patchStatus())
  onInvoke('app:patch-applied', () => takePatchApplied())
  onInvoke('app:restart', async () => {
    log.info('[app] restart requested')
    // app.exit 不经过 before-quit：有下载进行中时同样先确认，暂停后再重启（download 7.8）
    if (downloads && !(await downloads.confirmExit())) return
    app.relaunch()
    app.exit(0)
  })
  onInvoke('app:info', (): AppInfo => ({
    name: app.name,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: UI_PLATFORM,
    playerOpened: players.current.state.opened,
    disableGpuApplied,
    devModeApplied: isDevModeApplied(),
    deviceId: deviceId(),
    bossKeyActive: isBossKeyActive(),
  }))
  onInvoke('app:open-folder', async (p) => {
    const folder = p?.folder
    if (folder !== 'userData' && folder !== 'logs') return { ok: false, error: 'invalid folder' }
    const dir = folder === 'logs' ? logDir() : app.getPath('userData')
    await mkdir(dir, { recursive: true }).catch(() => {})
    const error = await shell.openPath(dir)
    if (error) log.warn(`[app] open ${folder} folder failed: ${error}`)
    return error ? { ok: false, error } : { ok: true }
  })
  onInvoke('app:open-external', (p) => {
    // 设置里的站外链接（许可、隐私政策等）也放到内置浏览器；mailto 等仍交给系统
    const url = String(p?.url ?? '')
    if (/^https?:/i.test(url)) browsers?.current.open(url, 'settings-link')
    else openExternal(url)
  })

  // ---- 账号（docs 17.9）----
  const acc = account!
  onInvoke('account:get', () => acc.state())
  onInvoke('account:sign-in', () => {
    track('sign_in_start', { method: 'window' })
    openLoginWindow(acc.signinUrl())
  })
  onInvoke('account:browser-login', () => acc.startBrowserLogin())
  onInvoke('account:browser-login-cancel', () => acc.cancelBrowserLogin())
  onInvoke('account:import-cookies', (p) => acc.importCookies(p?.header))
  onInvoke('account:sign-out', () => acc.signOut())

  // ---- 视频下载（specs/2026-12-17-download-videos.md 第 12 节）----
  if (downloads) registerDownloadIpc(downloads, downloadHooks)

  // ---- 手柄（specs/2026-12-17-gamepad.md 10.2）：只接受当前响应页面发来的可信输入 ----
  onSend('gamepad:input', (p, caller) => handleGamepadInput(p, caller))
}

/** 下载服务要用到的窗口操作（download/index.ts 的 DownloadHooks） */
const downloadHooks: import('./download').DownloadHooks = {
  push: (channel, payload) => {
    push(mainContents(), channel, payload)
    push(players?.current.contents(), channel, payload)
  },
  openLocal: (id) => void players.current.openLocal(id),
  playingRecord: () => players?.current.localRecord() ?? null,
  closePlayer: async () => {
    await players.current.closePage()
  },
  openOnline: (url) => void players.current.open(url, { reason: 'local-online' }),
  openDownloadsPage: (focus, entry) => openDownloads(focus, entry),
  onDownloadsPage: () => downloadsModalVisible,
  playerTheme: () => effectivePlayerTheme(),
  mainWindow: () => getMainWindow(),
}

app.on('second-instance', (_e, argv) => {
  showMainWindow()
  if (players) handleArgv(argv.slice(1))
})

app.on('before-quit', (e) => {
  // 有下载进行中时先确认（download 7.8）：用户选"退出"后暂停任务、结束进程，再重新调用 quit
  if (downloads && !downloads.readyToQuit(() => app.quit())) {
    e.preventDefault()
    return
  }
  appState.quitting = true
  account?.dispose()
})

app.on('window-all-closed', () => {
  if (!IS_MAC) app.quit()
})

app.on('activate', () => {
  // 点 Dock 图标重新显示主界面（macOS 惯例，docs 9.6）。主窗口被页面 window.close() 等方式销毁时重新创建
  if (getMainWindow()) showMainWindow()
  else if (mainHooks && app.isReady()) createMainWindow(mainHooks)
})

app.on('will-quit', () => destroyTray())

// GPU / 网络等子进程崩溃：播放广告等重型页面后主窗口黑屏时用于排查
app.on('child-process-gone', (_e, details) => {
  log.error(`[process] ${details.type} gone: ${details.reason} (exit ${details.exitCode})`)
})

app.on('web-contents-created', (_e, wc) => {
  // 不允许任何页面创建 <webview>
  wc.on('will-attach-webview', (e) => e.preventDefault())
  // 后台测试实例（YTDC_INACTIVE=1）一律静音，不打扰正在用电脑的人
  if (INACTIVE) wc.setAudioMuted(true)
  wc.on('preload-error', (_e, path, error) => log.error(`[preload] ${path} failed:`, error))
  // 开发模式：F12 / ⌥⌘I / Ctrl+Shift+I 打开当前页面的开发者工具（docs 17.10）
  attachDevToolsShortcut(wc)
  wc.on('render-process-gone', (_e, d) => log.error(`[render] wc#${wc.id} gone: ${d.reason}`))
})

app.whenReady().then(async () => {
  const s = settings().get()
  // 窗口创建前确定缩放比例：窗口最小尺寸、交通灯位置、页面首帧的 --ytdc-zoom 都按它
  initZoom()
  await setupSession(s.proxy, s.language)
  // 广告上报的网络拦截要在页面发出第一个请求前挂上（ad-block 5.4）
  applyAdblockNetwork(s.adBlock)
  // 窗口创建前恢复上次的主题：底色、本地启动页，并把主题写回 YouTube 的 PREF cookie（11.3）
  if (initTheme()) await applyThemeCookie(youtubeSession())
  await applyLanguageCookie(youtubeSession(), s.language)
  configureLoginItem(s.launchAtLogin)
  await syncPlayerSession()
  lastMainTheme = resolveMainTheme()
  nativeTheme.on('updated', () => void applyMainTheme())

  mainHooks = {
    proxyInfo: () => effectiveProxy(settings().get().proxy),
    openVideo: (url, reason) => void players.current.open(url, { reason }),
    onCloseRequest: onMainCloseRequest,
    onFocus: () => {
      if (browsers?.current.isShownInMain()) browsers.current.focus()
      else players?.current.onMainFocus()
      void downloads?.onMainFocus()
    },
    playerMainState: () => ({ opened: players?.current.state.opened ?? false }),
    browserMainState: () => ({ opened: browsers?.current.isOpen() ?? false }),
    switchWindow: () => switchWindow('main'),
    openInBrowser: (url) => browsers?.current.open(url, 'main-link'),
    mainCovered: () => !!browsers?.current.isShownInMain() || (players?.current.mode === 'single' && !!players.current.state.shown),
    onDomReady: () => {
      if (reopenDownloads) {
        const p = reopenDownloads
        reopenDownloads = null
        push(mainContents(), 'download:open', p)
      }
      if (!reopenSettingsTab) return
      const tab = reopenSettingsTab
      reopenSettingsTab = null
      push(mainContents(), 'settings:open', { tab })
    },
    openDownloads: () => openDownloads(undefined, 'shortcut'),
  }
  ipcMain.on(LANGUAGE_CHANNEL, (event) => {
    event.returnValue = settings().get().language
  })
  // 主界面主题：本地页面（启动页、网络错误提示页）在 preload 里同步读取，reload 后拿到的是最新值（11.3）。
  // 内置浏览器壳页用播放窗口主题（docs 17.8），和窗口创建时 additionalArguments 的规则一致
  ipcMain.on(THEME_CHANNEL, (event) => {
    event.returnValue = roleOf(event.sender) === 'browser' ? effectivePlayerTheme() : resolveMainTheme()
  })
  ipcMain.on(ZOOM_CHANNEL, (event) => {
    event.returnValue = zoomPercent()
  })
  // 广告屏蔽开关：只返回两个布尔值，和语言、缩放一样不经过调用方校验（ad-block 6）
  ipcMain.on(ADBLOCK_CHANNEL, (event) => {
    const config: AdblockConfig = { enabled: settings().get().adBlock, debug: IS_DEV }
    event.returnValue = config
  })
  createMainWindow(mainHooks)
  // 三端启动就常驻托盘图标，与"关闭主窗口时"设置无关（docs 9.6）
  ensureTray()

  players = new PlayerManager(
    s.windowMode,
    {
      closeMainWindow: closeMainWindowByUser,
      openInBrowser: (url) => browsers?.current.open(url, 'player-link'),
      switchWindow: () => switchWindow('player'),
      beforeShow: () => browsers?.current.hideFromMain(),
      stateChanged: () => refreshGamepad(),
    },
    (mode) => settings().setWindowMode(mode),
  )
  players.onSwitching((v) => push(mainContents(), 'window-mode:switching', v))
  setLoginBrowserHandler((url) => browsers?.current.open(url, 'login-link'))
  account = new AccountService({
    push: (state) => push(mainContents(), 'account:state', state),
    proxy: () => effectiveProxy(settings().get().proxy),
    language: () => settings().get().language,
    sessionChanged: async () => {
      // 登录态换了：播放页分区重新同步，已打开的页面重新加载；设置开着时重新加载后回到"账号"
      if (settingsModalVisible) reopenSettingsTab = 'account'
      if (downloadsModalVisible) reopenDownloads = {}
      reloadMain()
      if (players.current.state.opened) await players.current.reloadForTheme()
      else await syncPlayerSession()
    },
    showMain: () => showMainWindow(),
  })
  setLoginFallback({
    browserLogin: () => {
      openSettingsInMain('account')
      account?.startBrowserLogin()
    },
    openAccountSettings: () => openSettingsInMain('account'),
  })
  browsers = new BrowserManager(s.windowMode, {
    restoreMain: () => players.restoreAfterBrowser(),
    shownInMain: () => players.coveredByBrowser(),
    openSettings: () => {
      players.current.goMain()
      openSettingsInMain('window')
    },
    closeMainWindow: closeMainWindowByUser,
    switchWindow: () => switchWindow('browser'),
    toggleMaximize,
  })
  downloads = new DownloadService(downloadHooks)
  downloads.init()
  setOpenDownloadsHandler(() => openDownloads(undefined, 'shortcut'))
  // 缩放时窗口最小尺寸、macOS 交通灯位置跟着换算（页面本身的缩放由 zoom 模块处理）
  onZoomApplied(() => {
    applyZoomToMainWindow()
    players.current.onZoomChanged()
    browsers?.current.onZoomChanged()
  })

  settings().onChange((next, prev) => {
    push(mainContents(), 'settings:changed', next)
    if (next.mainTheme !== prev.mainTheme) void applyMainTheme()
    if (next.playerTheme !== prev.playerTheme) {
      void players.current.reloadForTheme()
      browsers?.current.setTheme()
    }
    if (next.launchAtLogin !== prev.launchAtLogin) configureLoginItem(next.launchAtLogin)
    if (next.language !== prev.language) void applyLanguage(next.language)
    if (JSON.stringify(next.proxy) !== JSON.stringify(prev.proxy)) {
      // 代理切换后重新加载主窗口和播放页（docs 11.1）
      void applyProxy(next.proxy).then(() => {
        retryAnalytics()
        reloadMain()
        const pwc = players.current.contents()
        if (pwc && players.current.state.opened) pwc.reload()
      })
    }
    if (next.adBlock !== prev.adBlock) applyAdblock(next.adBlock)
    // settings:set 保存前已经按新设置注册过（setSettings），这里是幂等的兜底
    if (next.bossKey.enabled !== prev.bossKey.enabled || next.bossKey.accelerator !== prev.bossKey.accelerator) applyBossKey(next.bossKey)
    // 手柄开关、确认键位置：重新推送 gamepad:state（gamepad 12.1）
    if (next.gamepad.enabled !== prev.gamepad.enabled || next.gamepad.confirm !== prev.gamepad.confirm) refreshGamepad()
  })

  registerIpc()
  // 手柄（specs/2026-12-17-gamepad.md）：前台窗口里最上面显示的页面响应，其它页面不轮询
  initGamepad({ player: () => players?.current ?? null, browser: () => browsers?.current ?? null })
  buildMenu()
  // 老板键 Ctrl+Shift+V（specs/2026-12-15-boss-key.md）：隐藏 / 显示窗口，播放页和主页面的 Shorts 跟着暂停 / 继续
  initBossKey(
    {
      onHiddenChange: (hidden) => {
        players.current.pushState()
        push(mainContents(), 'main:hidden', hidden)
        // 老板键隐藏了窗口时手柄不响应（gamepad 6.1）
        refreshGamepad()
      },
    },
    settings().get().bossKey,
  )
  // 只在未打包时挂上：自动化脚本用 app.evaluate 走和 settings:set 相同的路径改设置（老板键场景）
  if (IS_DEV) Object.assign(globalThis, { __ytdcSetSettings: setSettings })
  // 下载功能的验证场景（.claude/skills/verify-download）：closed Shadow DOM 里的弹层点不到，从主进程驱动服务
  // 手柄场景（.claude/skills/drive-player-page/gamepad-fixture.mjs）用 __ytdcBrowsers 打开本地网页到内置浏览器
  if (IS_DEV) Object.assign(globalThis, { __ytdcDownloads: downloads, __ytdcOpenDownloads: openDownloads, __ytdcPlayers: () => players.current, __ytdcBrowsers: () => browsers?.current, __ytdcSwitchMode: async (mode: 'single' | 'multi') => {
    const result = await players.switchMode(mode)
    if (result.ok) browsers?.switchMode(mode)
    return result
  } })
  startUpdater((st) => push(mainContents(), 'update:status', st))
  startPatchUpdater((st) => push(mainContents(), 'patch:status', st))

  handleArgv(process.argv.slice(1))
  // 使用统计（docs/ga-analytics.md）：每次启动一次，带版本、系统、语言、窗口模式
  initAnalytics()
  track('app_start', {
    app_version: app.getVersion(),
    platform: process.platform,
    os_version: process.getSystemVersion(),
    arch: process.arch,
    language: s.language,
    window_mode: s.windowMode,
    main_theme: s.mainTheme,
    zoom: s.zoom,
  })
  log.info(`[app] ready v${app.getVersion()} electron ${process.versions.electron} mode=${s.windowMode}${IS_DEV ? ' (dev)' : ''}`)
})

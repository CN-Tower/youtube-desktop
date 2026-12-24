import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, type WebContents } from 'electron'
import type { BrowserMainState, PlayerMainState } from '../../shared/ipc'
import { classify, isShortsUrl, isYouTubePageUrl as isYouTubeUrl, YOUTUBE_HOME } from '../../shared/urls'
import { appState } from '../app-state'
import { INACTIVE, IS_MAC, IS_WIN, UI_MAC, presentWindow } from '../env'
import { allowLocalPage, pushNavState, pushWindowState, registerContents, push } from '../ipc-router'
import { log } from '../log'
import { attachNavGuard } from '../nav-guard'
import { resolveMainTheme, themeBackground } from '../theme'
import { scaleMinSize, scaleTrafficLight } from '../zoom'
import { initTrafficLight, MAIN_TRAFFIC_LIGHT, setTrafficLightVisible } from './traffic-light'
import { MAIN_WINDOW, mainWindowState } from './window-state'
import { webPreferences } from './web-preferences'
import { openLoginWindow } from './login-window'

/**
 * 本地页面（17.4）：启动页（state=loading）和网络错误提示页。主窗口 preload 在这个页面上挂 header、四个按钮和设置 modal，
 * YouTube 页面提交之前窗口里显示的是它，连不上 YouTube 时也能刷新、打开设置。
 */
const OFFLINE_FILE = join(import.meta.dirname, '../../resources/offline.html')
const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href
allowLocalPage(OFFLINE_URL, ['main'])
/** 主框架导航开始后这么久还没有收到响应（未提交），按连接失败处理 */
const COMMIT_TIMEOUT = 10_000

function isOfflinePage(url: string) {
  return url.split(/[?#]/)[0] === OFFLINE_URL
}

export interface MainWindowHooks {
  /** 网络错误提示页显示的代理模式和地址 */
  proxyInfo(): { mode: string; url: string }
  openVideo(url: string, reason: string): void
  /** close 事件：返回 true 表示已处理（阻止默认关闭） */
  onCloseRequest(): boolean
  /** 主窗口获得焦点（单窗口模式下把焦点还给播放视图，docs 9.7 第 3 条） */
  onFocus(): void
  /** 主界面悬浮按钮的初始状态（docs 7.10）：页面加载完成后补发一次 */
  playerMainState(): PlayerMainState
  /** 主界面"打开浏览器"按钮的初始状态：页面加载完成后补发一次 */
  browserMainState(): BrowserMainState
  /** Ctrl+Tab：切到下一个打开着的页面（docs 7.11） */
  switchWindow(): void
  /** 站外地址：交给内置浏览器窗口（docs 17.8） */
  openInBrowser(url: string, reason: string): void
  /** 主页面当前是否被播放视图 / 浏览器页盖住：dom-ready 时重新下发，页面重新加载后状态不丢 */
  mainCovered(): boolean
  /** 主页面 dom-ready：主界面主题切换后可能需要重新打开设置 modal（7.12） */
  onDomReady(): void
  /** Ctrl+Shift+J（Windows / Linux）：打开下载管理（download 10.2）；macOS 在应用菜单"窗口 → 下载" */
  openDownloads(): void
}

let mainWindow: BrowserWindow | null = null

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

export function mainContents(): WebContents | null {
  return getMainWindow()?.webContents ?? null
}

/** 主页面当前是否被嵌入视图盖住，用来只在真正恢复时做一次重绘兜底 */
let mainCoveredState = false
const coveredListeners: (() => void)[] = []

/** 单窗口模式下视图叠放变化（setMainCovered 被调用）后回调：手柄重新判断由谁响应（gamepad 6.2） */
export function onMainCoveredChange(fn: () => void) {
  coveredListeners.push(fn)
}

/**
 * macOS 的合成器在移除 WebContentsView 后可能保留旧的 surface，窗口会黑屏，
 * 直到窗口尺寸变化重新分配 surface。用 1px 的尺寸变化强制重新合成（最大化 / 全屏时触发一次 resize）。
 */
export function nudgeMainWindowRepaint() {
  const win = getMainWindow()
  if (!win || win.isDestroyed() || win.isMinimized()) return
  const wc = win.webContents
  if (wc.isDestroyed()) return
  wc.invalidate()
  void wc.executeJavaScript('window.dispatchEvent(new Event("resize"))').catch(() => {})
  if (win.isFullScreen()) {
    const { width, height } = win.getContentBounds()
    win.setContentSize(width, height)
    return
  }
  const { width, height } = win.getContentBounds()
  // 最大化时高度已经贴住屏幕工作区，加 1px 会被裁掉，改用减 1px 再恢复
  const delta = win.isMaximized() ? -1 : 1
  win.setContentSize(width, height + delta)
  setTimeout(() => {
    if (win.isDestroyed()) return
    // 这 60ms 里窗口可能已经被别处恢复了正常尺寸（单窗口小窗里"回到主界面"：退出小窗的异步恢复
    // 和这里的重绘兜底同时在跑）。尺寸变了就别再把自己记录的旧尺寸设回去：Windows 上小窗的
    // 478×270 会被正常状态的最小尺寸 1000×640 夹住，主窗口变成最小尺寸，还会被窗口状态记忆写成
    // 正常尺寸。尺寸已经变过，说明窗口重新合成过了，这里的还原可以跳过。
    const now = win.getContentBounds()
    if (Math.abs(now.width - width) <= 1 && Math.abs(now.height - (height + delta)) <= 1) win.setContentSize(width, height)
    if (!wc.isDestroyed()) wc.invalidate()
  }, 60)
}

/**
 * 主页面被播放视图 / 内置浏览器视图盖住时：清掉拖拽区域（docs 9.3、9.7 第 1、2 条）。
 * 单窗口模式的两个宿主共用。
 *
 * 覆盖期间关闭主页面后台节流，保持渲染；恢复时**不重新打开节流**，否则被盖住期间停止出帧的
 * 页面会丢掉最后一张画面。恢复时再做一次窗口级重绘（移除 WebContentsView 后 macOS 合成器
 * 可能停留在黑帧）。
 */
export function setMainCovered(covered: boolean) {
  const wasCovered = mainCoveredState
  mainCoveredState = covered
  for (const fn of coveredListeners) fn()
  const wc = mainContents()
  if (!wc) return
  push(wc, 'main:covered', covered)
  if (covered) {
    wc.setBackgroundThrottling(false)
    return
  }
  if (wasCovered) nudgeMainWindowRepaint()
}

/** 主窗口被隐藏（macOS 关闭、Windows 托盘）时重新显示；最小化时 restore（docs 8.4） */
export function showMainWindow() {
  const win = getMainWindow()
  if (win) presentWindow(win)
}

/** 停在本地页面时要打开的 YouTube 地址：启动时为首页，加载失败后为失败的地址 */
let targetUrl = YOUTUBE_HOME
/** 启动页还在加载，加载完后再打开 targetUrl */
let startPending = false

/** 刷新主窗口：停在本地页面时重新加载 targetUrl（getURL 是已提交的地址，YouTube 还没响应时也是本地页面） */
export function reloadMain() {
  const wc = mainContents()
  if (!wc) return
  if (isOfflinePage(wc.getURL())) {
    startPending = false
    void wc.loadURL(targetUrl)
  } else wc.reload()
}

/**
 * 设置变化（主题、语言、广告屏蔽）后刷新主页面：
 * - YouTube 页面：重新加载当前页面，和 reloadMain 一样；
 * - 网络错误提示页：直接重新加载提示页本身（保留错误信息和查询参数），不重新请求 targetUrl。
 *   无网时重新请求 targetUrl 可能挂起 10s（或连接层的超时）才回到提示页，看起来像设置没生效。
 *   新主题 / 语言由页面加载时 preload 的同步通道读取，所以 reload 后立即生效（11.3、17.4）；
 * - 启动页（YouTube 请求还在等）：重新加载启动页让新设置马上生效，加载完再请求一次 targetUrl。
 */
export function reloadMainForSettings() {
  const wc = mainContents()
  if (!wc) return
  const url = wc.getURL()
  if (!isOfflinePage(url) || new URL(url).searchParams.get('state') !== 'loading') {
    wc.reload()
    return
  }
  startPending = true
  void wc
    .loadFile(OFFLINE_FILE, { query: { state: 'loading' } })
    .catch(() => {}) // 启动页被新的导航替换（ERR_ABORTED）
    .finally(() => {
      if (!startPending || wc.isDestroyed()) return
      startPending = false
      void wc.loadURL(targetUrl)
    })
}

/** 播放页里点击频道、话题等：主窗口加载该地址并显示（docs 8.7） */
export function loadInMain(url: string) {
  const win = getMainWindow()
  if (!win) return
  if (classify(url).kind === 'login') return openLoginWindow(url)
  // 启动参数里的地址：启动页加载完后直接打开它
  if (startPending) targetUrl = url
  else void win.webContents.loadURL(url)
  showMainWindow()
}

/**
 * 按当前缩放比例设置主窗口最小尺寸（页面 CSS 视口不小于设计尺寸），
 * 当前尺寸小于最小尺寸时同步放大；最大化、全屏时不处理。
 */
export function applyZoomToMainWindow() {
  const win = getMainWindow()
  if (!win) return
  const [minWidth, minHeight] = scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, win.getBounds())
  win.setMinimumSize(minWidth, minHeight)
  if (win.isMaximized() || win.isFullScreen()) return
  const [width, height] = win.getSize()
  if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight))
}

export function createMainWindow(hooks: MainWindowHooks): BrowserWindow {
  const bounds = mainWindowState.bounds()
  const [minWidth, minHeight] = scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, bounds)
  const win = new BrowserWindow({
    ...bounds,
    width: Math.max(bounds.width, minWidth),
    height: Math.max(bounds.height, minHeight),
    minWidth,
    minHeight,
    show: false,
    title: 'YouTube Desktop',
    titleBarStyle: 'hidden', // mac 保留交通灯；Windows 去掉标题栏，保留缩放边框
    ...(IS_MAC ? { trafficLightPosition: scaleTrafficLight(MAIN_TRAFFIC_LIGHT) } : {}),
    backgroundColor: themeBackground(resolveMainTheme()),
    webPreferences: webPreferences('main'),
  })
  mainWindow = win
  initTrafficLight(win, MAIN_TRAFFIC_LIGHT)
  if (!UI_MAC) setTrafficLightVisible(win, false)
  if (mainWindowState.isMaximized()) win.maximize()
  mainWindowState.manage(win)

  const wc = win.webContents
  registerContents(wc, 'main', () => getMainWindow())
  // 主窗口永远不需要声音，作为禁止播放的最后一道保险（docs 7.9）
  wc.setAudioMuted(true)


  attachNavGuard(wc, 'main', {
    openVideo: (url, reason) => hooks.openVideo(url, reason),
    openInMain: (url) => void wc.loadURL(url),
    openLogin: (url) => openLoginWindow(url),
    openInBrowser: (url) => hooks.openInBrowser(url, 'main-link'),
  })

  // 第三层兜底（docs 7.8）：命中说明前两层漏了入口，打日志
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return
    const c = classify(url)
    wc.setAudioMuted(INACTIVE || !isShortsUrl(c.url))
    if (c.kind === 'video' && !isShortsUrl(c.url)) {
      log.warn('[nav] fallback did-navigate-in-page hit (main → video)')
      hooks.openVideo(c.url, 'fallback-in-page')
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      else void wc.loadURL(YOUTUBE_HOME)
    }
  })
  wc.on('did-navigate', (_e, url) => {
    const c = classify(url)
    wc.setAudioMuted(INACTIVE || !isShortsUrl(c.url))
    if (c.kind === 'login') {
      // 前面的拦截都漏掉时，主窗口不能停在没有 header 的登录页
      log.warn('[nav] main window landed on login page, moving to login window')
      openLoginWindow(c.url)
      void wc.loadURL(YOUTUBE_HOME)
    } else if (c.kind === 'video' && !isShortsUrl(c.url)) {
      log.warn('[nav] fallback did-navigate hit (main → video)')
      hooks.openVideo(c.url, 'fallback-load')
      void wc.loadURL(YOUTUBE_HOME)
    } else if (c.kind === 'external') {
      // 兜底：非 YouTube 页面一律交给内置浏览器，主窗口退回（docs 17.8）
      log.warn('[nav] fallback did-navigate hit (main → external)')
      hooks.openInBrowser(c.url, 'fallback-did-navigate')
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      else void wc.loadURL(YOUTUBE_HOME)
    }
  })

  // ---- 网络错误提示页（17.4）：加载 YouTube 失败时不留白屏，提示检查代理设置 ----
  let commitTimer: NodeJS.Timeout | null = null
  /** 打开过本地页面（启动页、提示页），之后的每次导航都要把它们从历史里去掉，直到 YouTube 页面提交 */
  let localShown = false
  const clearCommitTimer = () => {
    if (commitTimer) clearTimeout(commitTimer)
    commitTimer = null
  }
  const showOffline = (url: string, code: number | string, desc: string) => {
    clearCommitTimer()
    const c = classify(url)
    targetUrl = c.kind === 'site' || (c.kind === 'video' && isShortsUrl(c.url)) ? c.url : YOUTUBE_HOME
    localShown = true
    const proxy = hooks.proxyInfo()
    log.warn(`[net] main frame load failed (${code} ${desc}), proxy=${proxy.mode}; showing offline page`)
    void wc.loadFile(OFFLINE_FILE, { query: { url: targetUrl, code: String(code), desc, mode: proxy.mode, proxy: proxy.url } })
  }
  wc.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return
    const kind = classify(details.url).kind
    if (kind !== 'site' && kind !== 'video') return
    clearCommitTimer()
    // 直连被墙时 TCP 连接会一直挂着（实测 90s 仍未失败），10s 没有响应就停止并显示提示页
    commitTimer = setTimeout(() => {
      commitTimer = null
      // 导航被取消时页面留在原地，不会有 did-navigate / did-fail-load，计时器清不掉。例如"频道状态和功能"
      // （/features）被服务器重定向到 studio.youtube.com，nav-guard 的 will-redirect 拦下交给内置浏览器。
      // 到点时已经没有进行中的导航，不是网络问题，不显示提示页（2026-12-09 修复）
      if (!wc.isWaitingForResponse()) {
        log.info('[net] commit timeout skipped: navigation already canceled')
        return
      }
      wc.stop()
      showOffline(details.url, 'TIMEOUT', 'connection timed out')
    }, COMMIT_TIMEOUT)
  })
  /**
   * 去掉历史里的本地页面（启动页、提示页），后退、前进不会回到它们，YouTube 页面的历史保留。
   * did-navigate 时新条目还没写入历史，放到下一轮事件循环（实测此时已写入）。
   */
  const dropLocalEntries = () => {
    setImmediate(() => {
      if (wc.isDestroyed()) return
      const nav = wc.navigationHistory
      for (let i = nav.length() - 1; i >= 0; i--) {
        if (i !== nav.getActiveIndex() && isOfflinePage(nav.getEntryAtIndex(i).url)) nav.removeEntryAtIndex(i)
      }
      pushNavState(wc)
    })
  }
  wc.on('did-navigate', (_e, url) => {
    clearCommitTimer()
    if (localShown) dropLocalEntries()
    if (isYouTubeUrl(url)) localShown = false
  })
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return // -3 ERR_ABORTED：被新的导航替换或主动 stop
    const kind = classify(url).kind
    if (kind !== 'site' && kind !== 'video') return
    showOffline(url, code, desc)
  })

  for (const evt of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading'] as const) {
    wc.on(evt as 'did-start-loading', () => pushNavState(wc))
  }
  wc.on('dom-ready', () => {
    pushNavState(wc)
    pushWindowState(win)
    push(wc, 'player:main-state', hooks.playerMainState())
    push(wc, 'browser:main-state', hooks.browserMainState())
    // 页面重新加载后恢复被盖住的状态（拖拽区域、固定按钮、背景节流）
    setMainCovered(hooks.mainCovered())
    // 老板键隐藏期间重新加载（例如跟随系统的主题变了）：Shorts 自动播放也要暂停（boss-key 3.3）
    push(wc, 'main:hidden', appState.hiddenByBossKey)
    hooks.onDomReady()
  })
  // Windows 上页面偶尔停在只画了一半的状态（部分缩略图 / 侧栏 / 筛选条没出来），切到别的窗口再回来才补全。
  // 页面加载完成后主动整窗重绘一次：nudge 会派发 resize 并做 1px 的尺寸变化，让 YouTube 重新排版 /
  // 重新合成停在半路的画面。
  wc.on('did-finish-load', () => {
    setTimeout(() => {
      if (!wc.isDestroyed()) nudgeMainWindowRepaint()
    }, 800)
  })

  // Ctrl+Tab：Chromium 把它当作浏览器级快捷键，页面收不到，在主进程处理（docs 7.11）。
  // defaultPrevented：设置页正在录制老板键的组合键，按键已被截获（boss-key 9.3），下同
  wc.on('before-input-event', (e, input) => {
    if (e.defaultPrevented) return
    if (input.type === 'keyDown' && input.key === 'Tab' && input.control && !input.alt && !input.meta && !input.shift) {
      e.preventDefault()
      if (!input.isAutoRepeat) hooks.switchWindow()
    }
  })

  // Ctrl+Shift+J 打开下载管理，和 Chrome 打开下载页的快捷键一致（download 10.2）；macOS 在应用菜单里
  if (!IS_MAC) {
    wc.on('before-input-event', (e, input) => {
      if (e.defaultPrevented || input.type !== 'keyDown' || input.isAutoRepeat) return
      if (input.control && input.shift && !input.alt && !input.meta && input.key.toLowerCase() === 'j') {
        e.preventDefault()
        hooks.openDownloads()
      }
    })
  }

  // Windows 快捷键：Alt+← / Alt+→ / Ctrl+R / F5（macOS 放在应用菜单里，docs 7.5）
  if (IS_WIN) {
    wc.on('before-input-event', (e, input) => {
      if (e.defaultPrevented || input.type !== 'keyDown') return
      const nav = wc.navigationHistory
      if (input.alt && !input.control && input.key === 'ArrowLeft') {
        if (nav.canGoBack()) nav.goBack()
        e.preventDefault()
      } else if (input.alt && !input.control && input.key === 'ArrowRight') {
        if (nav.canGoForward()) nav.goForward()
        e.preventDefault()
      } else if ((input.control && !input.alt && input.key.toLowerCase() === 'r') || input.key === 'F5') {
        reloadMain()
        e.preventDefault()
      }
    })
  }

  for (const evt of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur'] as const) {
    win.on(evt as 'focus', () => pushWindowState(win))
  }
  win.on('focus', () => hooks.onFocus())
  // 从别的程序窗口切回来时整窗重绘一次：Windows 上偶尔会出现部分内容停在加载到一半的画面，切走再切回来
  // 才补全（2026-12 用户反馈），和用户手工切窗口的恢复效果一致。
  win.on('focus', () => {
    if (!wc.isDestroyed()) wc.invalidate()
  })

  win.on('close', (e) => {
    if (hooks.onCloseRequest()) e.preventDefault()
  })
  win.on('closed', () => {
    mainWindow = null
  })

  win.once('ready-to-show', () => (INACTIVE ? win.showInactive() : win.show()))
  // 先打开本地启动页，再加载 YouTube：YouTube 返回响应之前窗口里显示启动页，header 和四个按钮可用
  targetUrl = YOUTUBE_HOME
  startPending = true
  localShown = true
  void wc
    .loadFile(OFFLINE_FILE, { query: { state: 'loading' } })
    .catch(() => {}) // 启动页被新的导航替换（ERR_ABORTED）
    .finally(() => {
      if (!startPending || wc.isDestroyed()) return
      startPending = false
      void wc.loadURL(targetUrl)
    })
  return win
}

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, nativeTheme, type WebContents } from 'electron'
import type { NavState } from '../../shared/ipc'
import { classify, isYouTubePageUrl as isYouTubeUrl, YOUTUBE_HOME } from '../../shared/urls'
import { INACTIVE, IS_MAC, IS_WIN, UI_MAC, presentWindow } from '../env'
import { allowLocalPage, pushWindowState, registerContents, push } from '../ipc-router'
import { log } from '../log'
import { attachNavGuard } from '../nav-guard'
import { initTrafficLight, MAIN_TRAFFIC_LIGHT, setTrafficLightVisible } from './traffic-light'
import { MAIN_WINDOW, mainWindowState } from './window-state'
import { webPreferences } from './web-preferences'
import { openLoginWindow } from './login-window'

/** 网络错误提示页（17.4）：本地页面，主窗口 preload 在这个页面上挂设置 modal */
const OFFLINE_FILE = join(import.meta.dirname, '../../resources/offline.html')
const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href
allowLocalPage(OFFLINE_URL)
/** 主框架导航开始后这么久还没有收到响应（未提交），按连接失败处理 */
const COMMIT_TIMEOUT = 20_000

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
}

let mainWindow: BrowserWindow | null = null

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
}

export function mainContents(): WebContents | null {
  return getMainWindow()?.webContents ?? null
}

/** 主窗口被隐藏（macOS 关闭、Windows 托盘）时重新显示；最小化时 restore（docs 8.4） */
export function showMainWindow() {
  const win = getMainWindow()
  if (win) presentWindow(win)
}

let lastFailedUrl = YOUTUBE_HOME

/** 刷新主窗口：停在网络错误提示页时重新加载失败的地址 */
export function reloadMain() {
  const wc = mainContents()
  if (!wc) return
  if (isOfflinePage(wc.getURL())) void wc.loadURL(lastFailedUrl)
  else wc.reload()
}

/** 播放页里点击频道、话题等：主窗口加载该地址并显示（docs 8.7） */
export function loadInMain(url: string) {
  const win = getMainWindow()
  if (!win) return
  if (classify(url).kind === 'login') return openLoginWindow(url)
  void win.webContents.loadURL(url)
  showMainWindow()
}

function pushNavState(wc: WebContents) {
  const state: NavState = {
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
  }
  push(wc, 'nav:state', state)
}

export function createMainWindow(hooks: MainWindowHooks): BrowserWindow {
  const bounds = mainWindowState.bounds()
  const win = new BrowserWindow({
    ...bounds,
    minWidth: MAIN_WINDOW.minWidth,
    minHeight: MAIN_WINDOW.minHeight,
    show: false,
    title: 'Tube Desktop',
    titleBarStyle: 'hidden', // mac 保留交通灯；Windows 去掉标题栏，保留缩放边框
    ...(IS_MAC ? { trafficLightPosition: MAIN_TRAFFIC_LIGHT } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f0f0f' : '#ffffff',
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
  })

  // 第三层兜底（docs 7.8）：命中说明前两层漏了入口，打日志
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return
    const c = classify(url)
    if (c.kind === 'video') {
      log.warn('[nav] fallback did-navigate-in-page hit (main → video)')
      hooks.openVideo(c.url, 'fallback-in-page')
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      else void wc.loadURL(YOUTUBE_HOME)
    }
  })
  wc.on('did-navigate', (_e, url) => {
    const c = classify(url)
    if (c.kind === 'login') {
      // 前面的拦截都漏掉时，主窗口不能停在没有 header 的登录页
      log.warn('[nav] main window landed on login page, moving to login window')
      openLoginWindow(c.url)
      void wc.loadURL(YOUTUBE_HOME)
    } else if (c.kind === 'video') {
      log.warn('[nav] fallback did-navigate hit (main → video)')
      hooks.openVideo(c.url, 'fallback-load')
      void wc.loadURL(YOUTUBE_HOME)
    }
  })

  // ---- 网络错误提示页（17.4）：加载 YouTube 失败时不留白屏，提示检查代理设置 ----
  let commitTimer: NodeJS.Timeout | null = null
  let offlineShown = false
  const clearCommitTimer = () => {
    if (commitTimer) clearTimeout(commitTimer)
    commitTimer = null
  }
  const showOffline = (url: string, code: number | string, desc: string) => {
    clearCommitTimer()
    lastFailedUrl = classify(url).kind === 'site' ? classify(url).url : YOUTUBE_HOME
    offlineShown = true
    const proxy = hooks.proxyInfo()
    log.warn(`[net] main frame load failed (${code} ${desc}), proxy=${proxy.mode}; showing offline page`)
    void wc.loadFile(OFFLINE_FILE, { query: { url: lastFailedUrl, code: String(code), desc, mode: proxy.mode, proxy: proxy.url } })
  }
  wc.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return
    const kind = classify(details.url).kind
    if (kind !== 'site' && kind !== 'video') return
    clearCommitTimer()
    // 直连被墙时 TCP 连接会一直挂着（实测 90s 仍未失败），20s 没有响应就停止并显示提示页
    commitTimer = setTimeout(() => {
      commitTimer = null
      wc.stop()
      showOffline(details.url, 'TIMEOUT', '连接超时')
    }, COMMIT_TIMEOUT)
  })
  let clearHistoryOnLoad = false
  wc.on('did-navigate', (_e, url) => {
    clearCommitTimer()
    if (offlineShown && isYouTubeUrl(url)) {
      offlineShown = false
      clearHistoryOnLoad = true
    }
  })
  // 去掉历史里的提示页，后退不会回到它。在 did-navigate 里 clear 不生效（导航还没写入历史），放到加载完成后
  wc.on('did-finish-load', () => {
    if (!clearHistoryOnLoad) return
    clearHistoryOnLoad = false
    wc.navigationHistory.clear()
    pushNavState(wc)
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
  })

  // Windows 快捷键：Alt+← / Alt+→ / Ctrl+R / F5（macOS 放在应用菜单里，docs 7.5）
  if (IS_WIN) {
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return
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

  win.on('close', (e) => {
    if (hooks.onCloseRequest()) e.preventDefault()
  })
  win.on('closed', () => {
    mainWindow = null
  })

  win.once('ready-to-show', () => (INACTIVE ? win.showInactive() : win.show()))
  void wc.loadURL(YOUTUBE_HOME)
  return win
}

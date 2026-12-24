import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, WebContentsView, shell, type Input, type WebContents, type WebPreferences } from 'electron'
import type { BrowserState } from '../../shared/ipc'
import type { WindowMode } from '../../shared/settings'
import { appState } from '../app-state'
import { IS_MAC, UI_MAC, presentWindow } from '../env'
import { allowLocalPage, push, pushWindowState, registerContents } from '../ipc-router'
import { log } from '../log'
import { openExternal } from '../nav-guard'
import { PARTITION } from '../session'
import { effectivePlayerTheme, themeBackground } from '../theme'
import { scaleMinSize, scaleTrafficLight, setZoomTipTarget, zoomFactor } from '../zoom'
import { track } from '../analytics'
import { LoadingView } from './loading-view'
import { getMainWindow, mainContents, setMainCovered, showMainWindow } from './main-window'
import {
  BROWSER_TRAFFIC_LIGHT,
  initTrafficLight,
  reapplyTrafficLight,
  setTrafficLight,
  setTrafficLightVisible,
} from './traffic-light'
import { BROWSER_WINDOW, browserWindowState } from './window-state'
import { webPreferences } from './web-preferences'

const SHELL_FILE = join(import.meta.dirname, '../../resources/browser.html')
const SHELL_URL = pathToFileURL(SHELL_FILE).href
allowLocalPage(SHELL_URL, ['browser'])

/** 内置浏览器 header 高度（CSS px），内容视图从它下面开始（docs 17.8） */
const HEADER_HEIGHT = 48

/**
 * 内容视图和主界面共用分区，共享 YouTube 登录态；网页本身不注入客户端 preload。
 */
function contentPreferences(): WebPreferences {
  return {
    partition: PARTITION,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    spellcheck: false,
    backgroundThrottling: false,
    // 广告等页面会创建 WebGL 上下文；移除内容视图后残留的 GPU 合成状态会让主窗口黑屏。
    // 内置浏览器主要打开条款、帮助等文档类页面，禁用 WebGL；视频解码等不受影响（docs 17.8）。
    webgl: false,
  }
}

function isHttpUrl(raw: string) {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** 浏览器页的快捷键：Ctrl+Tab、不带修饰键的 B 切换窗口（docs 7.11），不带修饰键的 G 最大化 / 退出最大化（docs 7.16） */
function shortcutKey(input: Input): 'ctrl-tab' | 'b' | 'g' | null {
  if (input.type !== 'keyDown' || input.isAutoRepeat || input.isComposing) return null
  if (input.key === 'Tab' && input.control && !input.alt && !input.meta && !input.shift) return 'ctrl-tab'
  if (input.control || input.alt || input.meta || input.shift) return null
  if (input.key === 'b' || input.key === 'B') return 'b'
  if (input.key === 'g' || input.key === 'G') return 'g'
  return null
}

/** 检查焦点是否在可输入的位置，在独立的 world 里执行，网页脚本改不了 document.activeElement */
const EDITING_WORLD_ID = 1801
const EDITING_CHECK = `(() => {
  if (document.designMode === 'on') return true
  let el = document.activeElement
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement
  if (!el) return false
  if (el.isContentEditable || el.getAttribute('role') === 'textbox') return true
  const tag = el.tagName
  // 焦点在 iframe 里时看不到里面的元素（可能是跨域的输入框），按输入处理
  if (tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME' || tag === 'FRAME' || tag === 'EMBED' || tag === 'OBJECT') return true
  if (tag === 'INPUT') return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(el.type)
  return false
})()`

export interface BrowserCallbacks {
  /** 单窗口模式：浏览器页盖到主窗口上（打开、切回来），下面的播放页暂停（docs 9.3） */
  shownInMain(): void
  /** B / Ctrl+Tab：切到下一个打开着的页面（docs 7.11） */
  switchWindow(): void
  /** 单窗口模式：浏览器页关闭后恢复主窗口的遮罩、交通灯和焦点 */
  restoreMain(): void
  /** 设置按钮：切到主界面并打开设置 modal */
  openSettings(): void
  /** header 的 Windows ✕：关闭浏览器页后按"关闭主窗口时"处理主窗口 */
  closeMainWindow(): void
  /** G：最大化 / 退出最大化浏览器页所在的窗口，全屏、小窗时由主进程忽略（docs 7.16） */
  toggleMaximize(win: BrowserWindow | null): void
}

/**
 * 内置浏览器（docs 17.8）：非 YouTube 页面在这里打开。
 * - 多窗口模式：独立 BrowserWindow，窗口页面是 header，内容用 WebContentsView 放在 header 下方；
 * - 单窗口模式：header 和内容都是主窗口上的 WebContentsView，关闭按钮显示在 header 左侧；
 * - 单实例复用；打开时显示加载图，内容页首次渲染后隐藏；跟随窗口缩放。
 */
export class BrowserHost {
  private win: BrowserWindow | null = null
  /** 单窗口模式下的 header 视图（多窗口模式用窗口自己的页面） */
  private shell: WebContentsView | null = null
  private content: WebContentsView | null = null
  /** 加载图、header、窗口底色都使用播放窗口主题设置（docs 8.10、17.8） */
  private loading = new LoadingView(effectivePlayerTheme)
  private opened = false
  private shown = false
  private title = ''
  private url = ''
  private loadingToken = 0
  private detachMain: (() => void) | null = null

  constructor(
    readonly mode: WindowMode,
    private readonly cb: BrowserCallbacks,
  ) {
    if (mode === 'single') this.watchMainWindow()
  }

  isOpen() {
    return this.opened
  }

  /** 推送给主页面，控制右下角"打开浏览器"按钮（docs 7.10） */
  private pushMainState() {
    push(mainContents(), 'browser:main-state', { opened: this.opened })
  }

  /** 浏览器页当前是否盖在主窗口上（单窗口模式）；主窗口的焦点钩子用它判断要不要抢焦点 */
  isShownInMain() {
    return this.mode === 'single' && this.opened && this.shown
  }

  contents(): WebContents | null {
    const wc = this.content?.webContents
    return wc && !wc.isDestroyed() ? wc : null
  }

  /** 壳页（header）的 webContents：多窗口是浏览器窗口自己的页面，单窗口是主窗口上的视图 */
  shellContents(): WebContents | null {
    const wc = this.mode === 'multi' ? this.win?.webContents : this.shell?.webContents
    return wc && !wc.isDestroyed() ? wc : null
  }

  hostWindow(): BrowserWindow | null {
    if (this.mode === 'multi') return this.win && !this.win.isDestroyed() ? this.win : null
    return getMainWindow()
  }

  private watchMainWindow() {
    const main = getMainWindow()
    if (!main) return
    const relayout = () => this.layout()
    const events = ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'] as const
    for (const evt of events) main.on(evt as 'resize', relayout)
    this.detachMain = () => {
      if (main.isDestroyed()) return
      for (const evt of events) main.off(evt as 'resize', relayout)
    }
  }

  async open(raw: string, reason: string) {
    if (!isHttpUrl(raw)) {
      log.warn(`[browser] rejected non-http url (${reason})`)
      return
    }
    if (this.mode === 'multi') this.openMulti(raw, reason)
    else this.openSingle(raw, reason)
    // 只统计入口和窗口模式，不带网址（docs/ga-analytics.md）
    track('open_browser', { reason, window_mode: this.mode })
  }

  // ---- 多窗口：独立浏览器窗口 ----

  private openMulti(url: string, reason: string) {
    const win = this.ensureWindow()
    const view = this.ensureContent()
    this.opened = true
    this.url = url
    this.title = ''
    this.attach(win, view)
    this.beginLoading()
    this.layout()
    void view.webContents.loadURL(url)
    presentWindow(win)
    view.webContents.focus()
    this.pushState()
    this.pushMainState()
    log.info(`[browser] open (multi, ${reason})`)
  }

  private ensureWindow(): BrowserWindow {
    const existing = this.win && !this.win.isDestroyed() ? this.win : null
    if (existing) return existing
    const bounds = browserWindowState.bounds()
    const [minWidth, minHeight] = scaleMinSize(BROWSER_WINDOW.minWidth, BROWSER_WINDOW.minHeight, bounds)
    const win = new BrowserWindow({
      ...bounds,
      width: Math.max(bounds.width, minWidth),
      height: Math.max(bounds.height, minHeight),
      minWidth,
      minHeight,
      show: false,
      titleBarStyle: 'hidden',
      ...(IS_MAC ? { trafficLightPosition: scaleTrafficLight(BROWSER_TRAFFIC_LIGHT) } : {}),
      backgroundColor: themeBackground(effectivePlayerTheme()),
      webPreferences: webPreferences('browser'),
    })
    this.win = win
    initTrafficLight(win, BROWSER_TRAFFIC_LIGHT)
    if (!UI_MAC) setTrafficLightVisible(win, false)
    if (browserWindowState.isMaximized()) win.maximize()
    browserWindowState.manage(win)
    registerContents(win.webContents, 'browser', () => this.hostWindow())
    this.setupShell(win.webContents)
    void win.loadFile(SHELL_FILE).catch(() => {})

    for (const evt of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur'] as const) {
      win.on(evt as 'focus', () => pushWindowState(win))
    }
    for (const evt of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'] as const) {
      win.on(evt as 'resize', () => this.layout())
    }
    win.on('close', (e) => {
      if (appState.quitting) return
      e.preventDefault()
      void this.closePage()
    })
    win.on('closed', () => this.onWindowClosed())
    return win
  }

  private closeMulti() {
    this.endLoading()
    // 直接销毁内容视图：广告等使用 WebGL 的页面留在后台可能让 GPU 合成器状态异常，
    // 主窗口移除视图后黑屏（docs 17.8）。下次打开重新创建，壳页面和窗口保留复用。
    this.disposeContent()
    const win = this.win
    if (win && !win.isDestroyed()) win.hide()
    this.reset()
    log.info('[browser] closed (multi)')
  }

  // ---- 单窗口：主窗口上的两个视图 ----

  private openSingle(url: string, reason: string) {
    const main = getMainWindow()
    if (!main) return
    const shellView = this.ensureShell()
    const view = this.ensureContent()
    this.opened = true
    this.shown = true
    this.url = url
    this.title = ''
    this.attach(main, shellView)
    this.attach(main, view)
    setMainCovered(true)
    setTrafficLight(main, BROWSER_TRAFFIC_LIGHT)
    this.cb.shownInMain()
    showMainWindow()
    this.beginLoading()
    this.layout()
    void view.webContents.loadURL(url)
    view.webContents.focus()
    this.pushState()
    this.pushMainState()
    log.info(`[browser] open (single, ${reason})`)
  }

  private ensureShell(): WebContentsView {
    if (this.shell && !this.shell.webContents.isDestroyed()) return this.shell
    const view = new WebContentsView({ webPreferences: webPreferences('browser') })
    view.setBackgroundColor(themeBackground(effectivePlayerTheme()))
    this.shell = view
    registerContents(view.webContents, 'browser', () => getMainWindow())
    this.setupShell(view.webContents)
    void view.webContents.loadFile(SHELL_FILE).catch(() => {})
    const content = this.contents()
    if (content) setZoomTipTarget(content, view.webContents)
    return view
  }

  private closeSingle() {
    const main = getMainWindow()
    this.endLoading()
    if (main && this.shell) {
      try {
        main.contentView.removeChildView(this.shell)
      } catch {
        // 窗口销毁中
      }
    }
    // 内容视图（可能用了 WebGL）直接销毁，避免残留的 GPU 合成状态让主窗口黑屏；
    // header 壳页面保留，下次打开复用。
    this.disposeContent()
    this.reset()
    this.cb.restoreMain()
    log.info('[browser] closed (single)')
  }

  /** 从宿主窗口移除并销毁内容视图（下次打开重新创建） */
  private disposeContent() {
    const view = this.content
    if (!view) return
    const win = this.mode === 'multi' ? this.win : getMainWindow()
    if (win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(view)
      } catch {
        // 未挂载
      }
    }
    if (!view.webContents.isDestroyed()) view.webContents.close()
    this.content = null
  }

  // ---- 视图与事件 ----

  private ensureContent(): WebContentsView {
    if (this.content && !this.content.webContents.isDestroyed()) return this.content
    const view = new WebContentsView({ webPreferences: contentPreferences() })
    view.setBackgroundColor('#ffffff')
    this.content = view
    this.setupContent(view.webContents)
    const shellWc = this.shellContents()
    if (shellWc) setZoomTipTarget(view.webContents, shellWc)
    return view
  }

  private attach(win: BrowserWindow, view: WebContentsView) {
    try {
      win.contentView.removeChildView(view)
    } catch {
      // 尚未挂载
    }
    win.contentView.addChildView(view)
  }

  private setupShell(wc: WebContents) {
    // header 里没有输入框：B、Ctrl+Tab 都直接切换，G 直接最大化 / 退出最大化
    wc.on('before-input-event', (e, input) => {
      const key = shortcutKey(input)
      if (!key) return
      e.preventDefault()
      if (key === 'g') this.cb.toggleMaximize(this.hostWindow())
      else this.cb.switchWindow()
    })
    wc.on('dom-ready', () => {
      this.pushState()
      this.pushTheme()
      const win = this.hostWindow()
      if (win) pushWindowState(win)
    })
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  }

  private setupContent(wc: WebContents) {
    // 窗口切换快捷键（docs 7.11）。Ctrl+Tab 是浏览器级快捷键，网页收不到，直接拦截；
    // B、G 不拦截（照常交给网页，输入框里要能打字），再查一次焦点，不在输入位置才切换窗口 / 最大化（docs 7.16）
    wc.on('before-input-event', (e, input) => {
      const key = shortcutKey(input)
      if (key === 'ctrl-tab') {
        e.preventDefault()
        this.cb.switchWindow()
      } else if (key === 'b') void this.unlessEditing(wc, () => this.cb.switchWindow())
      else if (key === 'g') void this.unlessEditing(wc, () => this.cb.toggleMaximize(this.hostWindow()))
    })
    wc.on('did-start-loading', () => this.pushState())
    wc.on('did-stop-loading', () => this.pushState())
    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument || details.url === 'about:blank') return
      this.url = details.url
    })
    wc.on('did-navigate', (_e, url) => {
      if (url === 'about:blank') return
      this.url = url
      this.pushState()
    })
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      this.url = url
      this.pushState()
    })
    wc.on('page-title-updated', (_e, title) => {
      this.title = title
      this.applyWindowTitle()
      this.pushState()
    })
    wc.on('dom-ready', () => {
      // 关闭时加载的 about:blank 不能把下一次打开的加载图提前隐藏掉
      if (wc.getURL() === 'about:blank') return
      this.title = wc.getTitle()
      this.applyWindowTitle()
      this.endLoadingSoon()
      this.pushState()
    })
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      this.endLoading()
      this.pushState()
    })
    // 所有 http(s) 链接都在这个视图里打开；其它协议交给系统或拦截
    wc.on('will-navigate', (e) => {
      if (isHttpUrl(e.url)) return
      e.preventDefault()
      if (e.url.startsWith('mailto:')) openExternal(e.url)
    })
    wc.setWindowOpenHandler(({ url }) => {
      if (isHttpUrl(url)) void wc.loadURL(url)
      else if (url.startsWith('mailto:')) openExternal(url)
      return { action: 'deny' }
    })
  }

  /** 内容视图的单字母快捷键：焦点不在输入位置时才执行 */
  private async unlessEditing(wc: WebContents, action: () => void) {
    const editing = await wc.executeJavaScriptInIsolatedWorld(EDITING_WORLD_ID, [{ code: EDITING_CHECK }]).catch(() => true)
    // 检查期间页面关闭或换了内容视图：不再执行
    if (editing !== false || !this.opened || wc.isDestroyed() || wc !== this.contents()) return
    action()
  }

  // ---- 布局 ----

  private contentBounds() {
    const win = this.hostWindow()
    if (!win) return { x: 0, y: 0, width: 0, height: 0 }
    const { width, height } = win.getContentBounds()
    const y = Math.round(HEADER_HEIGHT * zoomFactor())
    return { x: 0, y, width, height: Math.max(0, height - y) }
  }

  private layout() {
    const win = this.hostWindow()
    if (!win) return
    const { width, height } = win.getContentBounds()
    if (this.mode === 'single' && this.shell) this.shell.setBounds({ x: 0, y: 0, width, height })
    const bounds = this.contentBounds()
    this.content?.setBounds(bounds)
    this.loading.setBounds(bounds)
  }

  // ---- 加载图 ----

  private beginLoading() {
    this.loadingToken++
    const win = this.hostWindow()
    if (!win || !this.opened) return
    this.loading.show(win, this.contentBounds())
    this.loading.raise()
  }

  private endLoading() {
    this.loadingToken++
    this.loading.hide()
  }

  /** 内容页 dom-ready 后等两帧（首帧渲染）再移除；期间又打开了新页面则作废 */
  private endLoadingSoon() {
    const token = this.loadingToken
    const wc = this.contents()
    const finish = () => {
      if (token === this.loadingToken) this.loading.hide()
    }
    const timer = setTimeout(finish, 1000)
    if (!wc) {
      clearTimeout(timer)
      finish()
      return
    }
    void wc
      .executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))', true)
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer)
        finish()
      })
  }

  // ---- 状态 ----

  private pushState() {
    const shellWc = this.shellContents()
    if (!shellWc) return
    const wc = this.contents()
    const state: BrowserState = {
      embedded: this.mode === 'single',
      canGoBack: !!wc && wc.navigationHistory.canGoBack(),
      canGoForward: !!wc && wc.navigationHistory.canGoForward(),
      loading: !!wc && wc.isLoading(),
      title: this.title,
      url: this.url,
    }
    push(shellWc, 'browser:state', state)
  }

  private pushTheme() {
    const shellWc = this.shellContents()
    if (shellWc) push(shellWc, 'browser:theme', effectivePlayerTheme())
  }

  private applyWindowTitle() {
    if (this.win && !this.win.isDestroyed()) this.win.setTitle(this.title || 'YouTube Desktop')
  }

  private reset() {
    const wasOpen = this.opened
    this.opened = false
    this.shown = false
    this.title = ''
    this.url = ''
    this.pushState()
    if (wasOpen) this.pushMainState()
  }

  // ---- 对外操作 ----

  closePage() {
    if (!this.opened) {
      if (this.mode === 'multi') this.win?.hide()
      return
    }
    if (this.mode === 'multi') this.closeMulti()
    else this.closeSingle()
  }

  /**
   * header 的"打开主页面"：多窗口模式把主窗口显示到前面（浏览器窗口保留）；
   * 单窗口模式浏览器页盖住主窗口，关闭浏览器页回到主页面。
   */
  goMain() {
    if (this.mode === 'multi') {
      showMainWindow()
      return
    }
    void this.closePage()
  }

  /**
   * 显示浏览器页：主界面"打开浏览器"按钮、B / Ctrl+Tab 切换（docs 7.10、7.11）。
   * 多窗口模式把浏览器窗口显示到前面；单窗口模式把收起的浏览器页重新盖到主窗口上。
   */
  showPage() {
    if (!this.opened) return
    if (this.mode === 'multi') {
      const win = this.win
      if (!win || win.isDestroyed()) return
      presentWindow(win)
      this.focus()
      return
    }
    const main = getMainWindow()
    const shellView = this.shell
    const view = this.content
    if (!main || !shellView || !view || view.webContents.isDestroyed()) return
    if (!this.shown) {
      this.attach(main, shellView)
      this.attach(main, view)
      this.shown = true
      setMainCovered(true)
      setTrafficLight(main, BROWSER_TRAFFIC_LIGHT)
      this.layout()
      view.webContents.invalidate()
      this.cb.shownInMain()
      log.info('[browser] shown (single)')
    }
    showMainWindow()
    this.focus()
  }

  /**
   * 单窗口模式收起浏览器页（B / Ctrl+Tab 切到别的页面）：两个视图从主窗口移除，网页保留，
   * 之后可以再切回来，或点主界面右下角"打开浏览器"。关闭浏览器页（header 的关闭、打开主页面）仍然销毁内容视图。
   */
  hideFromMain() {
    if (this.mode !== 'single' || !this.opened || !this.shown) return
    const main = getMainWindow()
    this.endLoading()
    for (const view of [this.shell, this.content]) {
      if (!main || !view) continue
      try {
        main.contentView.removeChildView(view)
      } catch {
        // 未挂载
      }
    }
    this.shown = false
    this.cb.restoreMain()
    log.info('[browser] hidden (single)')
  }

  back() {
    const wc = this.contents()
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  }

  forward() {
    const wc = this.contents()
    if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
  }

  reload() {
    this.contents()?.reload()
  }

  /**
   * 手柄滚动网页（gamepad 9.6、10.2）：站外网页里没有客户端代码，只能在内容视图中心发可信的 mouseWheel。
   * 先发 mouseMove 到同一位置：紧接在别的输入之后直接发 mouseWheel，实测有一次不滚动（gamepad 3.1 第 7 项）。
   * Electron 的 deltaY 为负表示向下，这里的 dy 为正表示向下
   */
  scrollContent(dx: number, dy: number) {
    const wc = this.contents()
    const view = this.content
    if (!wc || !view || !this.opened) return
    const { width, height } = view.getBounds()
    const x = Math.round(width / 2)
    const y = Math.round(height / 2)
    wc.sendInputEvent({ type: 'mouseMove', x, y })
    wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: -dx, deltaY: -dy, canScroll: true })
  }

  /** 在默认浏览器中打开当前页面 */
  openInDefaultBrowser() {
    const url = this.contents()?.getURL() ?? ''
    if (isHttpUrl(url)) void shell.openExternal(url)
  }

  /** header 的设置按钮：单窗口模式先关闭浏览器页，再切到主界面打开设置 */
  openSettings() {
    if (this.mode === 'single') {
      void this.closePage()
      // 兜底：即使 opened 状态不同步，也确保两个视图从主窗口移除，避免设置弹窗被浏览器页盖住
      const main = getMainWindow()
      if (main) {
        if (this.shell) {
          try {
            main.contentView.removeChildView(this.shell)
          } catch {
            // 未挂载
          }
        }
        if (this.content) {
          try {
            main.contentView.removeChildView(this.content)
          } catch {
            // 未挂载
          }
        }
      }
      this.endLoading()
      const wc = this.contents()
      if (wc) void wc.loadURL('about:blank')
    }
    this.cb.openSettings()
  }

  focus() {
    const wc = this.contents() ?? this.shellContents()
    wc?.focus()
  }

  /** header 的 Windows ✕（多窗口关窗口，单窗口关闭浏览器页后按"关闭主窗口时"处理） */
  handleWindowClose() {
    if (this.mode === 'multi') {
      this.win?.close()
      return
    }
    void this.closePage()
    this.cb.closeMainWindow()
  }

  /** 主窗口 close：单窗口模式下先关闭浏览器页（和播放页的关闭方式一致） */
  onMainWindowClose() {
    if (this.mode === 'single' && this.opened) void this.closePage()
  }

  /** 主窗口获得焦点：浏览器页盖在主窗口上时把焦点还给网页 */
  onMainFocus() {
    if (this.isShownInMain()) this.focus()
  }

  /** 播放窗口主题设置、或跟随模式下主界面主题变化：更新 header、窗口 / 视图底色和加载图 */
  setTheme(theme: 'dark' | 'light' = effectivePlayerTheme()) {
    if (this.win && !this.win.isDestroyed()) this.win.setBackgroundColor(themeBackground(theme))
    if (this.shell && !this.shell.webContents.isDestroyed()) this.shell.setBackgroundColor(themeBackground(theme))
    this.loading.setTheme()
    this.pushTheme()
  }

  onZoomChanged() {
    const win = this.hostWindow()
    if (!win) return
    reapplyTrafficLight(win)
    if (this.mode === 'multi') {
      const [minWidth, minHeight] = scaleMinSize(BROWSER_WINDOW.minWidth, BROWSER_WINDOW.minHeight, win.getBounds())
      win.setMinimumSize(minWidth, minHeight)
      if (!win.isMaximized() && !win.isFullScreen()) {
        const [width, height] = win.getSize()
        if (width < minWidth || height < minHeight) {
          win.setSize(Math.max(width, minWidth), Math.max(height, minHeight))
        }
      }
    } else if (this.shown) {
      setTrafficLight(win, BROWSER_TRAFFIC_LIGHT)
    }
    this.layout()
  }

  destroy() {
    this.endLoading()
    this.loading.destroy()
    if (this.mode === 'multi') {
      const win = this.win
      const wasOpen = this.opened
      this.win = null
      this.closeViews()
      browserWindowState.unmanage()
      if (win && !win.isDestroyed()) win.destroy()
      this.reset()
      if (wasOpen) log.info('[browser] destroyed (multi)')
      return
    }
    const main = getMainWindow()
    if (main) {
      if (this.shell) {
        try {
          main.contentView.removeChildView(this.shell)
        } catch {
          // ignore
        }
      }
      if (this.content) {
        try {
          main.contentView.removeChildView(this.content)
        } catch {
          // ignore
        }
      }
    }
    const wasShown = this.isShownInMain()
    this.closeViews()
    this.detachMain?.()
    this.detachMain = null
    this.reset()
    if (wasShown) this.cb.restoreMain()
  }

  private closeViews() {
    const content = this.content?.webContents
    if (content && !content.isDestroyed()) content.close()
    const shellWc = this.mode === 'single' ? this.shell?.webContents : null
    if (shellWc && !shellWc.isDestroyed()) shellWc.close()
    this.content = null
    this.shell = null
  }

  private onWindowClosed() {
    this.endLoading()
    this.loading.destroy()
    this.closeViews()
    this.win = null
    this.reset()
  }
}

/** 单实例的内置浏览器：窗口模式切换时按新模式重建（打开的页面会关闭） */
export class BrowserManager {
  private host: BrowserHost

  constructor(mode: WindowMode, private readonly cb: BrowserCallbacks) {
    this.host = new BrowserHost(mode, cb)
  }

  get current() {
    return this.host
  }

  open(url: string, reason: string) {
    void this.host.open(url, reason)
  }

  switchMode(mode: WindowMode) {
    if (mode === this.host.mode) return
    if (this.host.isOpen()) log.info('[browser] closed on window mode switch')
    this.host.destroy()
    this.host = new BrowserHost(mode, this.cb)
  }
}

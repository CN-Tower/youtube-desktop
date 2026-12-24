import { BrowserWindow, WebContentsView, screen, type Rectangle, type WebContents } from 'electron'
import type { FloatDragPhase, ModeSwitchResult, PlayerPageState } from '../../shared/ipc'
import type { WindowMode } from '../../shared/settings'
import { classify, withStartTime } from '../../shared/urls'
import { appState } from '../app-state'
import { IS_MAC, IS_WIN, UI_MAC, presentWindow } from '../env'
import { push, pushNavState, pushWindowState, registerContents } from '../ipc-router'
import { log } from '../log'
import { attachNavGuard } from '../nav-guard'
import { syncPlayerSession } from '../player-session'
import { getStore } from '../store'
import { effectivePlayerTheme, themeBackground } from '../theme'
import { scaleMinSize, scaleTrafficLight } from '../zoom'
import { getMainWindow, loadInMain, mainContents, setMainCovered, showMainWindow } from './main-window'
import { initTrafficLight, MAIN_TRAFFIC_LIGHT, PLAYER_TRAFFIC_LIGHT, reapplyTrafficLight, setTrafficLight, setTrafficLightVisible } from './traffic-light'
import {
  MAIN_WINDOW,
  PLAYER_WINDOW,
  mainWindowState,
  miniMinSize,
  miniSize,
  miniWindowState,
  playerWindowState,
  type WindowStateKeeper,
} from './window-state'
import { webPreferences } from './web-preferences'
import { openLoginWindow } from './login-window'
import { track } from '../analytics'
import { localPlayerOf, localPlayerUrl } from '../download/pages'
import { LoadingView } from './loading-view'

export interface OpenOptions {
  reason: string
  /** 窗口模式切换后恢复：原来是暂停的 */
  startPaused?: boolean
  /** 窗口模式切换后恢复：不恢复小窗（docs 9.1 第 6 步） */
  noMini?: boolean
}

export interface ResumeInfo {
  url: string
  t: number
  paused: boolean
}

export interface HostCallbacks {
  /** 单窗口模式：播放页显示到最上面之前，收起盖在主窗口上的内置浏览器页 */
  beforeShow(): void
  /** B / Ctrl+Tab：切到下一个打开着的页面（docs 7.11） */
  switchWindow(): void
  /** 单窗口模式下播放页 header 的 ✕（Windows）：关闭播放页后按"关闭主窗口时"处理主窗口 */
  closeMainWindow(): void
  /** 站外链接：内置浏览器窗口（docs 17.8） */
  openInBrowser(url: string): void
  /** 播放页状态推送后（打开、关闭、进出小窗、悬浮窗）：手柄重新判断由谁响应（gamepad 6.2） */
  stateChanged(): void
}

/**
 * width / height 是悬浮窗尺寸。background：悬浮窗固定黑底，不跟随主题（docs 9.4）
 */
const FLOAT = { width: 368, height: 207, margin: 24, minTop: 64, background: '#000000' }
/**
 * 主界面右下角悬浮按钮的宽度、间距和页面滚动条宽度：悬浮窗默认位置让出这一块，不盖住按钮（docs 9.4）。
 * 按钮的 right 相对页面 clientWidth（经典滚动条占 16px），悬浮窗位置按窗口内容区宽度算，
 * 所以要多让出滚动条的 16px。
 */
const FLOAT_BUTTON = { width: 44, gap: 12, scrollbar: 16 }
const BAR_HEIGHT = 48
/**
 * 置顶层级。macOS / Linux 用 floating。Electron 45.6.1 在 Windows 上把 floating 等层级当成
 * "排在任务栏后面"（NativeWindowViews::MoveBehindTaskBarIfNeeded），SetWindowPos 之后窗口反而丢掉
 * WS_EX_TOPMOST，退到普通窗口后面（2026-12 Windows 实测）。Windows 改用 normal：setAlwaysOnTop(true)
 * 的 z-order 仍是 kFloatingWindow，只是不套用"任务栏后面"的处理，是真正的置顶窗口。
 */
const ALWAYS_ON_TOP_LEVEL: 'normal' | 'floating' = IS_WIN ? 'normal' : 'floating'

/** 同一个视频（本地播放页按记录 ID 比较，download 11.4）：同一条正在播放时只显示播放页，不重新加载 */
function sameVideo(a: string, b: string) {
  const la = localPlayerOf(a)
  const lb = localPlayerOf(b)
  if (la || lb) return !!la && !!lb && la.id === lb.id && lb.t === undefined
  const ca = classify(a)
  const cb = classify(b)
  if (ca.kind !== 'video' || cb.kind !== 'video') return false
  const id = (u: string) => {
    const x = new URL(u)
    return x.pathname === '/watch' ? x.searchParams.get('v') : x.pathname
  }
  return id(ca.url) === id(cb.url)
}

function waitEvent(win: BrowserWindow, evt: 'leave-full-screen', timeout = 1500) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(done, timeout)
    function done() {
      clearTimeout(t)
      win.off(evt, done)
      resolve()
    }
    win.once(evt, done)
  })
}

/** 在页面主世界执行脚本，带超时（页面不可见等情况下 rAF 不会执行） */
function runScript(wc: WebContents, script: string, timeout: number) {
  return Promise.race([
    wc.executeJavaScript(script, true).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeout)),
  ]).then(() => undefined)
}

/**
 * 播放页承载（docs 5.1 PlayerHost）：对外提供 open、goMain、togglePin、enterMini、exitMini、close，
 * 多窗口用独立播放窗口，单窗口用主窗口上的 WebContentsView。
 */
export abstract class PlayerHost {
  abstract readonly mode: WindowMode
  readonly state = {
    opened: false,
    shown: false,
    pinned: false,
    mini: false,
    float: false,
    shrinking: false,
    videoRatio: 16 / 9,
    startPaused: false,
  }
  private preMini: { maximized: boolean; pinned: boolean } | null = null
  /** 小窗退出的过渡：序号用于作废进行中的过渡，waiter 等页面按正常布局渲染完成 */
  private miniExitSeq = 0
  private miniExitWaiter: (() => void) | null = null
  private miniExiting = false
  private cursorTimer: NodeJS.Timeout | null = null
  private lastHover = ''
  /** 上一次发给主页面的悬浮按钮状态，避免重复推送 */
  private lastMainState = ''

  /** 单窗口模式：播放页被内置浏览器页盖住（docs 9.3） */
  protected coveredByBrowser = false

  constructor(protected readonly cb: HostCallbacks) {}

  /** 播放页据此暂停 / 继续播放（player:state.covered） */
  setCoveredByBrowser(covered: boolean) {
    if (this.coveredByBrowser === covered) return
    this.coveredByBrowser = covered
    if (this.state.opened) log.info(`[player] ${covered ? 'covered by' : 'revealed from'} browser`)
    this.pushState()
  }

  abstract hostWindow(): BrowserWindow | null
  abstract contents(): WebContents | null
  protected abstract normalState(): WindowStateKeeper
  protected abstract normalMinSize(): [number, number]
  abstract open(url: string, opts: OpenOptions): Promise<void>

  /**
   * 在播放页播放已下载的视频（download 11.4）：拼出本地播放页地址，走 open 的同一套流程（加载图、显示、小窗恢复），
   * 统计 open_player 的 reason 为 local。t 为起播时间（窗口模式切换、主题切换后重新打开）
   */
  openLocal(id: string, opts: Partial<OpenOptions> & { t?: number } = {}) {
    return this.open(localPlayerUrl(id, opts.t), { ...opts, reason: opts.reason ?? 'local' })
  }

  /** 当前播放页是本地播放页时返回记录 ID */
  localRecord(): string | null {
    const wc = this.contents()
    if (!this.state.opened || !wc || wc.isDestroyed()) return null
    return localPlayerOf(wc.getURL())?.id ?? null
  }

  abstract goMain(): void
  /** 切到别的页面前让出前台：取消置顶等（回到主界面、B / Ctrl+Tab 切到内置浏览器都会调用） */
  abstract yieldFront(): void
  /** 单窗口"关闭当前页"、悬浮窗 ✕；多窗口为关闭（隐藏）播放窗口 */
  abstract closePage(): Promise<void> | void
  /** 播放页 header 的 ✕（Windows 三键）、window:close */
  abstract handleWindowClose(): void
  /** 主窗口 close 事件，返回 true 表示已处理（阻止默认关闭） */
  abstract onMainWindowClose(): boolean
  /** 窗口模式切换：彻底销毁 */
  abstract destroy(): Promise<void>
  restore(): void {}

  // ---- 加载图（独立 WebContentsView，docs 8.2）----
  protected abstract showLoading(): void
  protected abstract hideLoading(): void
  protected abstract layoutLoading(): void
  protected abstract raiseLoading(): void
  protected loadingSeq = 0
  /**
   * 当前文档已经 dom-ready（之后没有新的跨文档导航）。dom-ready 之后页面可能还在加载子资源，
   * `isLoading()` 仍为 true，不能用它判断加载图能不能收起。
   */
  protected documentReady = false

  /** 显示加载图，返回本次的序号：期间有新的导航时序号会被覆盖，用于只隐藏自己触发的那一次 */
  protected beginLoading() {
    this.loadingSeq++
    this.showLoading()
    return this.loadingSeq
  }

  protected endLoading() {
    this.loadingSeq++
    this.hideLoading()
  }

  /** 过渡结束收起加载图：期间开始了新的导航时交给导航的 dom-ready 收起 */
  protected finishTransitionLoading(token: number) {
    if (!token || this.loadingSeq !== token) return
    const wc = this.contents()
    const pending = !!wc && !wc.isDestroyed() && !this.documentReady && wc.isLoading()
    if (!pending) this.endLoading()
  }

  /**
   * 小窗 / 悬浮窗切换前，等页面按新布局（隐藏 header、播放器铺满）渲染完成，再改窗口或视图尺寸。
   * macOS 的窗口缩放动画会占住主进程：动画结束后才推 state 的话，页面整个动画期间都是旧布局，
   * header 会在小窗 / 悬浮窗里露出来（2026-12 实测约 400ms）。页面被隐藏时 rAF 不执行，靠超时兜底。
   * 轮询的是客户端自己注入的 class，不读 YouTube DOM。
   */
  protected async waitPlayerLayout(cls: 'ytdc-mini' | 'ytdc-float', timeout = 300) {
    // 窗口隐藏时（例如上次在小窗状态下关闭、重新打开视频时先进入小窗再显示）没什么可闪的，不必等
    const win = this.hostWindow()
    if (!win || !win.isVisible() || !this.documentReady) return
    const wc = this.contents()
    if (!wc || wc.isDestroyed()) return
    await runScript(
      wc,
      `new Promise((resolve) => {
        const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve))
        const check = () => (document.documentElement.classList.contains('${cls}') ? done() : requestAnimationFrame(check))
        check()
      })`,
      timeout,
    )
  }

  /** 取消小窗退出的过渡：关闭 / 销毁播放页时调用，恢复页面内容 */
  protected cancelMiniExit() {
    this.miniExitSeq++
    this.miniExiting = false
    const waiter = this.miniExitWaiter
    this.miniExitWaiter = null
    waiter?.()
    const wc = this.contents()
    if (wc && !wc.isDestroyed()) {
      void runScript(wc, `document.documentElement.classList.remove('ytdc-mini-exiting')`, 300)
    }
  }

  /** 页面完成小窗退出后的正常布局渲染（player:mini-exit-ready） */
  miniExitReady() {
    const waiter = this.miniExitWaiter
    this.miniExitWaiter = null
    waiter?.()
  }

  /** 等待页面的正常布局渲染通知，超时兜底 */
  private waitMiniExitReady(timeout: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.miniExitWaiter = null
        resolve()
      }, timeout)
      this.miniExitWaiter = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  /** DOM 就绪后等两帧（首帧渲染）再移除，期间来了新的导航则不隐藏 */
  protected endLoadingSoon() {
    const seq = this.loadingSeq
    const wc = this.contents()
    let done = false
    const finish = () => {
      if (done) return
      done = true
      if (seq === this.loadingSeq) this.hideLoading()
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
  floatDrag(_phase: FloatDragPhase): void {}
  onMainFocus(): void {}
  /** 主界面"打开播放页"按钮：多窗口把播放窗口显示到前面，单窗口把悬浮窗恢复铺满 */
  openPageFromMain(): void {}
  /** 单窗口悬浮窗恢复铺满：页面已完成完整布局的渲染（docs 9.7 第 4 条） */
  floatExitReady(): void {}
  /** 内置浏览器页关闭 / 设置切回主界面后，按当前播放状态恢复主窗口交通灯 */
  restoreTrafficLight(): void {
    if (this.mode !== 'single') return
    const win = this.hostWindow()
    if (!win) return
    setTrafficLight(win, this.state.shown || this.state.mini ? PLAYER_TRAFFIC_LIGHT : MAIN_TRAFFIC_LIGHT)
  }
  /** 主题变化：单窗口更新播放视图底色，避免浅色主题下页面加载前是黑屏 */
  setTheme(_theme: 'dark' | 'light'): void {}

  /** 窗口缩放变化：交通灯按新比例摆放，正常尺寸的最小尺寸重新换算（小窗退出时再应用） */
  onZoomChanged() {
    const win = this.hostWindow()
    if (!win) return
    reapplyTrafficLight(win)
    if (this.state.mini) return
    const [minWidth, minHeight] = this.normalMinSize()
    win.setMinimumSize(minWidth, minHeight)
    if (win.isMaximized() || win.isFullScreen()) return
    const [width, height] = win.getSize()
    if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight))
  }

  /**
   * 播放页主题变化（设置切换、跟随模式下主窗口变化）：同步播放页分区的 PREF 后按当前进度重新加载。
   * 播放页主题由它自己的 PREF 决定，不能只改 html[dark]，否则 YouTube 的组件样式会不一致。
   */
  async reloadForTheme() {
    await syncPlayerSession()
    if (!this.state.opened) return
    this.setTheme(effectivePlayerTheme())
    const wc = this.contents()
    if (!wc) return
    const resume = await this.readResume()
    if (resume) {
      this.state.startPaused = resume.paused
      void wc.loadURL(withStartTime(resume.url, resume.t))
    } else {
      wc.reload()
    }
  }

  pageState(): PlayerPageState {
    const s = this.state
    return {
      embedded: this.mode === 'single',
      pinned: s.pinned,
      mini: s.mini,
      float: s.float,
      shrinking: s.shrinking,
      startPaused: s.startPaused,
      covered: this.coveredByBrowser,
      hidden: appState.hiddenByBossKey,
    }
  }

  pushState() {
    push(this.contents(), 'player:state', this.pageState())
    this.syncMainState()
    this.cb.stateChanged()
  }

  /**
   * 主界面的悬浮按钮（docs 7.10）：播放页打开 / 关闭时推送。
   * 主页面重新加载后由 main-window.ts 在 dom-ready 时补发一次。
   */
  protected syncMainState() {
    const key = String(this.state.opened)
    if (key === this.lastMainState) return
    this.lastMainState = key
    push(mainContents(), 'player:main-state', { opened: this.state.opened })
  }

  /** 播放页 webContents 的公共初始化：角色登记、导航守卫、状态推送、兜底分流 */
  protected setupContents(wc: WebContents) {
    registerContents(wc, 'player', () => this.hostWindow())
    attachNavGuard(wc, 'player', {
      openVideo: (url) => void wc.loadURL(url),
      openInMain: (url) => loadInMain(url),
      openLogin: (url) => openLoginWindow(url),
      openInBrowser: (url) => this.cb.openInBrowser(url),
    })
    // Ctrl+Tab：Chromium 把它当作浏览器级快捷键，页面收不到，在主进程处理（docs 7.11）
    wc.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.key === 'Tab' && input.control && !input.alt && !input.meta && !input.shift) {
        e.preventDefault()
        if (!input.isAutoRepeat) this.cb.switchWindow()
      }
    })
    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument || details.url === 'about:blank') return
      this.documentReady = false
      if (this.state.opened) this.beginLoading()
    })
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      this.endLoading()
    })
    wc.on('dom-ready', () => {
      pushNavState(wc)
      if (wc.getURL() !== 'about:blank') this.endLoadingSoon()
      if (wc.getURL() === 'about:blank') return
      this.documentReady = true
      this.pushState()
      const host = this.hostWindow()
      if (host) pushWindowState(host)
      // startPaused 只对窗口模式切换后的第一次加载有效
      this.state.startPaused = false
    })
    for (const evt of ['did-navigate', 'did-start-loading', 'did-stop-loading'] as const) {
      wc.on(evt as 'did-start-loading', () => pushNavState(wc))
    }
    // 兜底：播放页落到了站外页面，交给内置浏览器，播放页回退
    wc.on('did-navigate', (_e, url) => {
      if (!this.state.opened) return
      const c = classify(url)
      if (c.kind !== 'external') return
      log.warn('[nav] fallback did-navigate hit (player → external)')
      this.cb.openInBrowser(c.url)
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    })
    // 兜底（docs 8.7）：播放页跳到了非视频页面，交给主窗口，播放页回退
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      pushNavState(wc)
      const c = classify(url)
      if (c.kind === 'site') {
        log.warn('[nav] fallback did-navigate-in-page hit (player → site)')
        loadInMain(c.url)
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      }
    })
  }

  // ---- 固定（docs 8.5）----

  setPinned(pinned: boolean, silent = false) {
    const win = this.hostWindow()
    if (!win) return
    win.setAlwaysOnTop(pinned, ALWAYS_ON_TOP_LEVEL)
    this.state.pinned = pinned
    if (!silent) this.pushState()
  }

  togglePin() {
    if (!this.state.opened) return
    this.setPinned(!this.state.pinned)
  }

  // ---- 小窗（docs 8.6、9.5）----

  canEnterMini() {
    return this.state.opened
  }

  async enterMini() {
    const win = this.hostWindow()
    if (!win || this.state.mini || this.miniExiting || !this.canEnterMini()) return
    if (win.isFullScreen()) {
      win.setFullScreen(false)
      await waitEvent(win, 'leave-full-screen')
    }
    this.preMini = { maximized: win.isMaximized(), pinned: this.state.pinned }
    this.normalState().unmanage() // 正常尺寸不被小窗覆盖
    if (this.preMini.maximized) win.unmaximize()
    win.setMaximizable(false)
    win.setFullScreenable(false)
    const loadingToken = win.isVisible() && this.documentReady ? this.beginLoading() : 0
    // 先切页面布局再缩放窗口：setBounds 的 macOS 动画会阻塞主进程，动画后再推 state 会慢一整段动画
    try {
      this.state.mini = true
      this.state.shrinking = true
      this.pushState()
      await this.waitPlayerLayout('ytdc-mini')
      if (!this.state.mini || this.miniExiting || win.isDestroyed()) return
      const ratio = this.state.videoRatio
      const [mw, mh] = miniMinSize(ratio)
      win.setMinimumSize(mw, mh)
      win.setBounds(miniWindowState.boundsFor(ratio, win), IS_MAC && win.isVisible())
      win.setAspectRatio(ratio)
      miniWindowState.manage(win)
      this.setPinned(true, true)
      setTrafficLightVisible(win, false)
      this.state.shrinking = false
      this.pushState()
      // 等页面按小窗尺寸渲染两帧再收起加载图
      await this.waitPlayerLayout('ytdc-mini')
      if (!this.state.mini || win.isDestroyed()) return
      this.startCursorWatch(win)
      log.info(`[player] enter mini (${this.mode})`)
    } finally {
      this.finishTransitionLoading(loadingToken)
    }
  }

  /**
   * 退出小窗。窗口放大后、页面按新尺寸出第一帧之前，显示的还是小窗布局的旧画面，
   * 会缩在放大后窗口的左上角（2026-12 用户反馈）。和悬浮窗恢复铺满一样，先把页面内容隐藏为透明，
   * 等隐藏渲染出来再恢复窗口、让页面切回正常布局，页面渲染完成后再显示。
   * immediate：关闭 / 销毁播放页时恢复尺寸即可，不需要过渡。
   */
  async exitMini(immediate = false) {
    const win = this.hostWindow()
    if (!win || !this.state.mini || this.miniExiting) return // 幂等，多个入口都会调用
    this.miniExiting = true
    const seq = ++this.miniExitSeq
    const wc = this.contents()
    const pre = this.preMini
    this.stopCursorWatch()
    miniWindowState.unmanage()
    const animated = !immediate && win.isVisible() && this.documentReady && !!wc && !wc.isDestroyed()
    // 过渡期间窗口大小会变化、页面还在重排，先盖一层加载图，避免露出空白 / 主题底色
    const loadingToken = animated ? this.beginLoading() : 0
    try {
      if (animated) {
        await runScript(
          wc!,
          `(async () => {
            document.documentElement.classList.add('ytdc-mini-exiting')
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            return true
          })()`,
          300,
        )
      }
      if (seq !== this.miniExitSeq || win.isDestroyed() || !this.state.mini) return
      win.setAspectRatio(0)
      win.setMaximizable(true)
      win.setFullScreenable(true)
      const [mw, mh] = this.normalMinSize()
      win.setMinimumSize(mw, mh)
      win.setBounds(this.normalState().bounds(), IS_MAC && win.isVisible())
      this.normalState().manage(win)
      if (pre?.maximized) win.maximize()
      this.state.mini = false
      this.state.shrinking = false
      this.setPinned(pre?.pinned ?? false, true)
      setTrafficLightVisible(win, true)
      this.preMini = null
      this.pushState()
      log.info(`[player] exit mini (${this.mode})`)
      if (!animated || seq !== this.miniExitSeq || !wc || wc.isDestroyed()) return
      await this.waitMiniExitReady(500)
      if (seq !== this.miniExitSeq || win.isDestroyed() || !wc || wc.isDestroyed()) return
      await runScript(wc, `document.documentElement.classList.remove('ytdc-mini-exiting')`, 300)
    } finally {
      if (seq === this.miniExitSeq) this.miniExiting = false
      this.finishTransitionLoading(loadingToken)
    }
  }

  toggleMini() {
    if (this.state.mini) void this.exitMini()
    else void this.enterMini()
  }

  /**
   * 页面在 loadedmetadata 时上报视频宽高比。小窗中换了比例不同的视频：docs 8.6 原为保持宽度重算高度，
   * 横屏 480 宽切到竖屏会变成 480×853，所以改为保持长边、右下角不动（docs 17.1）。
   */
  setVideoRatio(ratio: number) {
    if (!Number.isFinite(ratio) || ratio < 0.2 || ratio > 5) return
    if (Math.abs(ratio - this.state.videoRatio) < 0.01) return
    this.state.videoRatio = ratio
    const win = this.hostWindow()
    if (!win || !this.state.mini) return
    const b = win.getBounds()
    const size = miniSize(ratio, Math.max(b.width, b.height))
    const [mw, mh] = miniMinSize(ratio)
    win.setAspectRatio(0)
    win.setMinimumSize(mw, mh)
    win.setBounds({ x: b.x + b.width - size.width, y: b.y + b.height - size.height, ...size })
    win.setAspectRatio(ratio)
  }

  /** 小窗悬浮条显示时 macOS 交通灯一起显示（docs 8.6） */
  setBarVisible(visible: boolean) {
    const win = this.hostWindow()
    if (win && this.state.mini) setTrafficLightVisible(win, visible)
  }

  /** Windows 下拖拽区域属于非客户区，页面收不到鼠标事件，小窗期间由主进程每 100ms 轮询鼠标位置 */
  private startCursorWatch(win: BrowserWindow) {
    this.stopCursorWatch()
    this.lastHover = ''
    this.cursorTimer = setInterval(() => {
      if (win.isDestroyed()) return this.stopCursorWatch()
      const p = screen.getCursorScreenPoint()
      const b = win.getContentBounds()
      const inWindow = win.isVisible() && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
      const inBar = inWindow && p.y < b.y + BAR_HEIGHT
      const key = `${inWindow}|${inBar}`
      if (key === this.lastHover) return
      this.lastHover = key
      push(this.contents(), 'player:hover', { inWindow, inBar })
    }, 100)
  }

  private stopCursorWatch() {
    if (this.cursorTimer) clearInterval(this.cursorTimer)
    this.cursorTimer = null
  }

  protected resetState() {
    this.cancelMiniExit()
    this.stopCursorWatch()
    Object.assign(this.state, { opened: false, shown: false, pinned: false, mini: false, float: false, shrinking: false, startPaused: false })
    this.preMini = null
    this.endLoading()
    this.syncMainState()
  }

  /** 窗口模式切换第 3 步：读取恢复信息（在播放页主世界执行，超时 1s，失败时只恢复地址） */
  async readResume(): Promise<ResumeInfo | null> {
    const wc = this.contents()
    if (!this.state.opened || !wc || wc.isDestroyed()) return null
    const url = wc.getURL()
    // 本地播放页也返回 { url, t, paused }（download 11.4）：地址用本地播放页地址，进度取页面里的 <video>
    const local = localPlayerOf(url)
    if (local) return this.readLocalResume(wc, local.id)
    if (classify(url).kind !== 'video') return null
    const script = `(() => {
      const v = document.querySelector('#movie_player video') || document.querySelector('#shorts-player video') || document.querySelector('video')
      return { url: location.href, t: Math.floor(v ? v.currentTime : 0), paused: v ? v.paused : false }
    })()`
    try {
      const r = (await Promise.race([
        wc.executeJavaScript(script, true),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000)),
      ])) as ResumeInfo
      return { url: classify(r.url).url, t: Number(r.t) || 0, paused: !!r.paused }
    } catch (e) {
      log.warn('[player] read resume failed, only url restored:', (e as Error).message)
      return { url: classify(url).url, t: 0, paused: false }
    }
  }

  private async readLocalResume(wc: WebContents, id: string): Promise<ResumeInfo> {
    const script = `(() => {
      const v = document.querySelector('video, audio')
      return { t: Math.floor(v ? v.currentTime : 0), paused: v ? v.paused : false }
    })()`
    try {
      const r = (await Promise.race([
        wc.executeJavaScript(script, true),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000)),
      ])) as { t: number; paused: boolean }
      return { url: localPlayerUrl(id), t: Number(r.t) || 0, paused: !!r.paused }
    } catch (e) {
      log.warn('[player] read local resume failed:', (e as Error).message)
      return { url: localPlayerUrl(id), t: 0, paused: false }
    }
  }
}

// =============================================================================
// 多窗口：独立播放窗口（docs 8）
// =============================================================================

export class MultiWindowHost extends PlayerHost {
  readonly mode = 'multi' as const
  private win: BrowserWindow | null = null
  private loading = new LoadingView()

  protected showLoading() {
    const win = this.hostWindow()
    if (!win) return
    const { width, height } = win.getContentBounds()
    this.loading.show(win, { x: 0, y: 0, width, height })
  }
  protected hideLoading() {
    this.loading.hide()
  }
  protected layoutLoading() {
    const win = this.hostWindow()
    if (!win) return
    const { width, height } = win.getContentBounds()
    this.loading.setBounds({ x: 0, y: 0, width, height })
  }
  protected raiseLoading() {
    this.loading.raise()
  }

  hostWindow() {
    return this.win && !this.win.isDestroyed() ? this.win : null
  }
  contents() {
    return this.hostWindow()?.webContents ?? null
  }
  protected normalState() {
    return playerWindowState
  }
  protected normalMinSize(): [number, number] {
    return scaleMinSize(PLAYER_WINDOW.minWidth, PLAYER_WINDOW.minHeight, this.hostWindow()?.getBounds())
  }

  private ensureWindow(): BrowserWindow {
    const existing = this.hostWindow()
    if (existing) return existing
    const bounds = playerWindowState.bounds()
    const [minWidth, minHeight] = scaleMinSize(PLAYER_WINDOW.minWidth, PLAYER_WINDOW.minHeight, bounds)
    const win = new BrowserWindow({
      ...bounds,
      width: Math.max(bounds.width, minWidth),
      height: Math.max(bounds.height, minHeight),
      minWidth,
      minHeight,
      show: false,
      titleBarStyle: 'hidden',
      ...(IS_MAC ? { trafficLightPosition: scaleTrafficLight(PLAYER_TRAFFIC_LIGHT) } : {}),
      backgroundColor: themeBackground(effectivePlayerTheme()),
      webPreferences: webPreferences('player'),
    })
    this.win = win
    initTrafficLight(win, PLAYER_TRAFFIC_LIGHT)
    if (!UI_MAC) setTrafficLightVisible(win, false)
    if (playerWindowState.isMaximized()) win.maximize()
    playerWindowState.manage(win)
    this.setupContents(win.webContents)

    for (const evt of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur'] as const) {
      win.on(evt as 'focus', () => pushWindowState(win))
    }
    for (const evt of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'] as const) {
      win.on(evt as 'resize', () => this.layoutLoading())
    }
    // 关闭 = 隐藏并换成 about:blank，复用窗口（docs 8.8）；退出应用时放开
    win.on('close', (e) => {
      if (appState.quitting) return
      e.preventDefault()
      void this.closePage()
    })
    win.on('closed', () => {
      this.loading.destroy()
      this.win = null
      this.resetState()
    })
    return win
  }

  async open(url: string, opts: OpenOptions) {
    const win = this.ensureWindow()
    const wc = win.webContents
    this.state.startPaused = !!opts.startPaused
    const already = this.state.opened && sameVideo(wc.getURL(), url)
    // 播放页独立分区：加载前同步主分区 Cookie，PREF 用播放页主题（8.10）。本地播放页不需要 Cookie，跳过（download 11.4）
    if (!already && !localPlayerOf(url)) await syncPlayerSession()
    if (!already) {
      this.beginLoading()
      void wc.loadURL(url)
      // 只统计入口和窗口模式，不带视频地址（docs/ga-analytics.md）
      track('open_player', { reason: opts.reason, window_mode: this.mode })
    }
    const wasHidden = !win.isVisible()
    this.state.opened = true
    this.state.shown = true
    if (wasHidden && !opts.noMini && getStore().get('windowState.playerWasMini')) {
      // 上次关闭时是小窗：先在隐藏状态下进入小窗，再显示，避免先大后小
      await this.enterMini()
    }
    presentWindow(win)
    this.pushState()
    log.info(`[player] open (multi, ${opts.reason})${already ? ' same video' : ''}`)
  }

  goMain() {
    log.info('[player] go main (multi)')
    this.yieldFront()
    showMainWindow()
  }

  /** 与参考项目一致：取消置顶，其它窗口才能到前面；小窗状态下不取消（docs 8.4） */
  yieldFront() {
    if (this.state.pinned && !this.state.mini) this.setPinned(false)
  }

  openPageFromMain() {
    const win = this.hostWindow()
    if (win && this.state.opened) presentWindow(win)
  }

  /** 播放页主题变化：多窗口更新播放窗口底色 */
  setTheme(theme: 'dark' | 'light') {
    this.hostWindow()?.setBackgroundColor(themeBackground(theme))
    this.loading.setTheme()
  }

  async closePage() {
    const win = this.hostWindow()
    if (!win || !this.state.opened) {
      win?.hide()
      return
    }
    if (win.isFullScreen()) {
      win.setFullScreen(false)
      await waitEvent(win, 'leave-full-screen')
    }
    const wasMini = this.state.mini
    getStore().set('windowState.playerWasMini', wasMini)
    win.hide()
    this.cancelMiniExit()
    if (wasMini) await this.exitMini(true)
    if (this.state.pinned) this.setPinned(false, true)
    this.endLoading()
    void win.webContents.loadURL('about:blank') // 停止播放、释放页面内存
    this.state.opened = false
    this.state.shown = false
    this.syncMainState()
    log.info('[player] closed (multi)')
  }

  handleWindowClose() {
    this.hostWindow()?.close()
  }

  onMainWindowClose() {
    return false
  }

  async destroy() {
    const win = this.hostWindow()
    if (!win) return this.resetState()
    this.cancelMiniExit()
    if (this.state.mini) await this.exitMini(true)
    if (this.state.pinned) this.setPinned(false, true)
    playerWindowState.unmanage()
    this.loading.destroy()
    win.destroy()
    this.win = null
    this.resetState()
  }
}

// =============================================================================
// 单窗口：主窗口上的 WebContentsView（docs 9）
// =============================================================================

export class SingleWindowHost extends PlayerHost {
  readonly mode = 'single' as const
  private view: WebContentsView | null = null
  private loading = new LoadingView()
  /** 悬浮窗位置按到内容区右、下边缘的距离记录，只保存在内存；默认在按钮左侧（docs 9.4） */
  private floatPos = {
    right: FLOAT.margin + FLOAT_BUTTON.width + FLOAT_BUTTON.gap + FLOAT_BUTTON.scrollbar,
    bottom: FLOAT.margin,
  }
  private drag: { cursor: Electron.Point; bounds: Rectangle } | null = null
  private detach: (() => void) | null = null
  /** 悬浮窗恢复铺满的过渡序号：状态变化时递增，作废进行中的过渡 */
  private floatExitSeq = 0
  private floatExitWaiter: (() => void) | null = null
  /** 过渡期间视图背景是透明的，主题变化不能覆盖 */
  private floatExitPending = false

  constructor(cb: HostCallbacks) {
    super(cb)
    const main = getMainWindow()
    if (main) {
      const relayout = () => this.layout()
      const events = ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore'] as const
      for (const evt of events) main.on(evt as 'resize', relayout)
      this.detach = () => {
        if (main.isDestroyed()) return
        for (const evt of events) main.off(evt as 'resize', relayout)
      }
    }
  }

  hostWindow() {
    return getMainWindow()
  }
  contents() {
    const wc = this.view?.webContents
    return wc && !wc.isDestroyed() ? wc : null
  }

  private loadingBounds() {
    const main = getMainWindow()
    if (!main) return { x: 0, y: 0, width: 0, height: 0 }
    if (this.state.float) {
      const b = this.floatBounds()
      if (b) return b
    }
    const { width, height } = main.getContentBounds()
    return { x: 0, y: 0, width, height }
  }
  protected showLoading() {
    const main = getMainWindow()
    if (!main) return
    this.loading.show(main, this.loadingBounds())
    this.loading.setBorderRadius(this.state.float ? 8 : 0)
  }
  protected hideLoading() {
    this.loading.hide()
  }
  protected layoutLoading() {
    this.loading.setBounds(this.loadingBounds())
    this.loading.setBorderRadius(this.state.float ? 8 : 0)
  }
  protected raiseLoading() {
    this.loading.raise()
  }

  protected normalState() {
    return mainWindowState
  }
  protected normalMinSize(): [number, number] {
    return scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, this.hostWindow()?.getBounds())
  }
  canEnterMini() {
    return this.state.opened && this.state.shown // 小窗只能从铺满的播放页进入
  }

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view
    const view = new WebContentsView({ webPreferences: webPreferences('player') })
    view.setBackgroundColor(themeBackground(effectivePlayerTheme()))
    this.view = view
    this.setupContents(view.webContents)
    return view
  }

  /** coverMain：主页面清掉拖拽区域、保持渲染（docs 9.3、9.7 第 1、2 条） */
  private coverMain(covered: boolean) {
    setMainCovered(covered)
  }

  async open(url: string, opts: OpenOptions) {
    const view = this.ensureView()
    const wc = view.webContents
    this.state.startPaused = !!opts.startPaused
    const already = this.state.opened && sameVideo(wc.getURL(), url)
    // 播放页独立分区：加载前同步主分区 Cookie，PREF 用播放页主题（8.10）。本地播放页不需要 Cookie，跳过（download 11.4）
    if (!already && !localPlayerOf(url)) await syncPlayerSession()
    if (!already) {
      this.beginLoading()
      void wc.loadURL(url)
      // 只统计入口和窗口模式，不带视频地址（docs/ga-analytics.md）
      track('open_player', { reason: opts.reason, window_mode: this.mode })
    }
    this.state.opened = true
    showMainWindow()
    this.show()
    log.info(`[player] open (single, ${opts.reason})${already ? ' same video' : ''}`)
  }

  /** 播放页铺满主窗口：打开视频、悬浮窗"恢复" */
  private show() {
    const main = getMainWindow()
    const view = this.view
    if (!main || !view) return
    // 播放页要在最上面：先收起盖在主窗口上的浏览器页（例如浏览器页打开时从启动参数打开视频）
    this.cb.beforeShow()
    if (this.state.shown) {
      this.pushState()
      view.webContents.focus()
      return
    }
    this.coverMain(true) // 先通知主页面清掉拖拽区域，再挂载视图
    if (this.state.float) {
      // 悬浮窗恢复铺满需要先隐藏内容再放大，异步完成（docs 9.7 第 4 条）
      void this.showFromFloat(main, view)
      return
    }
    // 从悬浮窗关闭后底色还是黑色，重新打开时换回主题底色
    view.setBackgroundColor(this.viewBackground())
    main.contentView.addChildView(view)
    view.setBorderRadius(0)
    this.state.shown = true
    this.layout()
    this.raiseLoading()
    setTrafficLight(main, PLAYER_TRAFFIC_LIGHT)
    this.pushState()
    view.webContents.focus()
  }

  /**
   * 悬浮窗 → 铺满（docs 9.7 第 4 条）：视图放大后、页面按新尺寸出第一帧之前，显示的仍是悬浮窗的旧画面，
   * 放大后会闪在左上角。先把页面内容隐藏为透明（视图背景也设为透明），等悬浮窗尺寸的画面变空白后再放大；
   * 页面按完整布局渲染后发 `player:float-exit-ready`，再恢复显示。
   */
  private async showFromFloat(main: BrowserWindow, view: WebContentsView) {
    const seq = ++this.floatExitSeq
    const wc = view.webContents
    this.floatExitPending = true
    // 悬浮窗恢复铺满通常没有导航（dom-ready 不会再触发），过渡期间也先显示加载图，
    // 等页面按完整布局显示出来再隐藏（docs 9.4）
    const loadingToken = this.beginLoading()
    try {
      view.setBackgroundColor('#00000000')
      await runScript(
        wc,
        `(async () => {
          document.documentElement.classList.add('ytdc-float-exiting')
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          return true
        })()`,
        300,
      )
      if (seq !== this.floatExitSeq || !this.state.float || wc.isDestroyed()) return
      this.state.float = false
      this.state.shrinking = false
      this.state.shown = true
      view.setBorderRadius(0)
      this.layout()
      setTrafficLight(main, PLAYER_TRAFFIC_LIGHT)
      this.pushState()
      await this.waitFloatExitReady(500)
      if (seq !== this.floatExitSeq || wc.isDestroyed()) return
      view.setBackgroundColor(themeBackground(effectivePlayerTheme()))
      await runScript(wc, `document.documentElement.classList.remove('ytdc-float-exiting')`, 300)
      if (!wc.isDestroyed()) wc.focus()
    } finally {
      if (seq === this.floatExitSeq) this.floatExitPending = false
      // 过渡期间开始了新的导航（序号变了），或文档还没 dom-ready、正在加载时，由导航的 dom-ready 负责收起；
      // 其余情况在这里收起，过渡被打断（回到悬浮窗）也一样。
      // 不能只看 isLoading()：dom-ready 之后子资源还在加载时它仍为 true，这次的 dom-ready 已经过去，
      // 没有人再收起加载图，要等 15s 超时（2026-12-05 实测，刚打开视频就从悬浮窗恢复铺满时出现）
      const pending = !this.documentReady && wc.isLoading()
      if (this.loadingSeq === loadingToken && !wc.isDestroyed() && !pending) this.endLoading()
    }
  }

  /** 页面完成完整布局渲染的通知（docs 9.7 第 4 条） */
  floatExitReady() {
    const waiter = this.floatExitWaiter
    this.floatExitWaiter = null
    waiter?.()
  }

  /** 等待页面的完整布局渲染通知，超时兜底 */
  private waitFloatExitReady(timeout: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.floatExitWaiter = null
        resolve()
      }, timeout)
      this.floatExitWaiter = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  /** 打断悬浮窗恢复铺满的过渡（回到悬浮窗、关闭、销毁） */
  private cancelFloatExit() {
    this.floatExitSeq++
    this.floatExitPending = false
    const waiter = this.floatExitWaiter
    this.floatExitWaiter = null
    waiter?.()
    const wc = this.contents()
    if (wc) void wc.executeJavaScript(`document.documentElement.classList.remove('ytdc-float-exiting')`).catch(() => {})
    this.view?.setBackgroundColor(this.viewBackground())
  }

  /** 播放视图底色：悬浮窗固定黑色（docs 9.4），铺满时跟随播放页主题 */
  private viewBackground(theme: 'dark' | 'light' = effectivePlayerTheme()) {
    return this.state.float ? FLOAT.background : themeBackground(theme)
  }

  /** 主题变化：更新播放视图底色（过渡中保持透明，悬浮窗保持黑色） */
  setTheme(theme: 'dark' | 'light') {
    if (this.floatExitPending) return
    this.view?.setBackgroundColor(this.viewBackground(theme))
    this.loading.setTheme()
  }

  restore() {
    if (this.state.float) this.show()
  }

  openPageFromMain() {
    if (!this.state.opened) return
    if (this.state.float) this.show()
    else this.view?.webContents.focus()
  }

  goMain() {
    const main = getMainWindow()
    if (!main || !this.state.shown) return
    this.cancelFloatExit()
    log.info('[player] go main (single → float)')
    this.yieldFront()
    this.state.shown = false
    this.coverMain(false)
    setTrafficLight(main, MAIN_TRAFFIC_LIGHT)
    void this.enterFloat()
    main.webContents.focus()
  }

  /** 单窗口下小窗是主窗口本身，先恢复；再取消置顶 */
  yieldFront() {
    if (this.state.mini) void this.exitMini()
    if (this.state.pinned) this.setPinned(false, true)
  }

  private async enterFloat() {
    const main = getMainWindow()
    const view = this.view
    if (!main || !view) return
    const loadingToken = main.isVisible() && this.documentReady ? this.beginLoading() : 0
    try {
      this.state.float = true
      this.state.shrinking = true
      this.pushState()
      // 与 enterMini 一样先让页面切到悬浮窗布局，再缩小视图，避免 header 在悬浮窗里露出来
      await this.waitPlayerLayout('ytdc-float')
      if (!this.state.float || this.view !== view || main.isDestroyed()) return
      view.setBackgroundColor(FLOAT.background)
      if (IS_MAC) {
        // docs 9.7 第 5 条：macOS 视图位置和页面画面分别提交，先移除视图，50ms 后按悬浮窗尺寸重新挂载
        main.contentView.removeChildView(view)
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
        if (!this.state.float || this.view !== view || main.isDestroyed()) return
        this.layout()
        view.setBorderRadius(8)
        this.state.shrinking = false
        this.pushState()
        main.contentView.addChildView(view)
        this.raiseLoading()
      } else {
        this.layout()
        view.setBorderRadius(8)
        this.state.shrinking = false
        this.pushState()
      }
      // 等页面按悬浮窗尺寸渲染两帧再收起加载图
      await this.waitPlayerLayout('ytdc-float')
    } finally {
      this.finishTransitionLoading(loadingToken)
    }
  }

  async closePage() {
    const main = getMainWindow()
    const view = this.view
    if (!main || !view || !this.state.opened) return
    this.cancelFloatExit()
    this.cancelMiniExit()
    if (this.state.mini) await this.exitMini(true)
    if (this.state.pinned) this.setPinned(false, true)
    main.contentView.removeChildView(view)
    this.endLoading()
    void view.webContents.loadURL('about:blank') // 保留 webContents，下次打开更快
    Object.assign(this.state, { opened: false, shown: false, float: false, shrinking: false })
    this.coveredByBrowser = false
    this.coverMain(false)
    setTrafficLight(main, MAIN_TRAFFIC_LIGHT)
    main.webContents.focus()
    main.webContents.invalidate() // 移除视图后重绘主页面
    this.syncMainState()
    log.info('[player] closed (single)')
  }

  handleWindowClose() {
    void this.closePage()
    this.cb.closeMainWindow()
  }

  /** macOS 红灯、Cmd+W：播放页铺满时先关闭播放页，主窗口照常按平台规则处理（docs 9.6） */
  onMainWindowClose() {
    if (this.state.opened && (this.state.shown || this.state.mini)) void this.closePage()
    return false
  }

  /** 切到其它应用再切回来，焦点回到主页面；播放页铺满时还给播放视图（docs 9.7 第 3 条） */
  onMainFocus() {
    setImmediate(() => {
      if (this.state.shown && this.view && !this.view.webContents.isDestroyed()) this.view.webContents.focus()
    })
  }

  private floatBounds(): Rectangle | null {
    const main = getMainWindow()
    if (!main) return null
    const { width, height } = main.getContentBounds()
    const w = FLOAT.width
    const h = FLOAT.height
    const x = Math.max(0, Math.min(width - w, width - w - this.floatPos.right))
    const y = Math.max(FLOAT.minTop, Math.min(height - h, height - h - this.floatPos.bottom))
    return { x: Math.round(x), y: Math.round(y), width: w, height: h }
  }

  /** 按 getContentBounds 重算，不用自动缩放（docs 9.2） */
  layout() {
    const main = getMainWindow()
    const view = this.view
    if (!main || !view) return
    if (this.state.float) {
      const b = this.floatBounds()
      if (b) view.setBounds(b)
    } else if (this.state.shown) {
      const { width, height } = main.getContentBounds()
      view.setBounds({ x: 0, y: 0, width, height })
    }
    this.layoutLoading()
  }

  /** 悬浮窗拖动：页面只报告阶段，位置由主进程按鼠标屏幕坐标计算（docs 9.4） */
  floatDrag(phase: FloatDragPhase) {
    const main = getMainWindow()
    const view = this.view
    if (!main || !view || !this.state.float) return
    if (phase === 'start') {
      this.drag = { cursor: screen.getCursorScreenPoint(), bounds: view.getBounds() }
      return
    }
    if (!this.drag) return
    const p = screen.getCursorScreenPoint()
    const { width, height } = main.getContentBounds()
    const b = this.drag.bounds
    const x = Math.max(0, Math.min(width - b.width, b.x + p.x - this.drag.cursor.x))
    const y = Math.max(FLOAT.minTop, Math.min(height - b.height, b.y + p.y - this.drag.cursor.y))
    this.floatPos = { right: width - b.width - x, bottom: height - b.height - y }
    view.setBounds({ x: Math.round(x), y: Math.round(y), width: b.width, height: b.height })
    this.layoutLoading()
    if (phase === 'end') this.drag = null
  }

  async destroy() {
    const main = getMainWindow()
    const view = this.view
    this.cancelFloatExit()
    this.cancelMiniExit()
    if (this.state.mini) await this.exitMini(true)
    if (this.state.pinned) this.setPinned(false, true)
    if (main && view) {
      main.contentView.removeChildView(view)
      setTrafficLight(main, MAIN_TRAFFIC_LIGHT)
    }
    this.coverMain(false)
    this.loading.destroy()
    view?.webContents.close()
    this.view = null
    this.detach?.()
    this.detach = null
    this.resetState()
  }
}

// =============================================================================
// 窗口模式切换（docs 9.1）
// =============================================================================

export class PlayerManager {
  private host: PlayerHost
  private switching = false
  private listeners = new Set<(switching: boolean) => void>()

  constructor(
    mode: WindowMode,
    private readonly cb: HostCallbacks,
    private readonly persistMode: (mode: WindowMode) => void,
  ) {
    this.host = this.create(mode)
  }

  private create(mode: WindowMode): PlayerHost {
    return mode === 'single' ? new SingleWindowHost(this.cb) : new MultiWindowHost(this.cb)
  }

  get current(): PlayerHost {
    return this.host
  }

  get isSwitching() {
    return this.switching
  }

  openPageFromMain() {
    this.host.openPageFromMain()
  }

  floatExitReady() {
    this.host.floatExitReady()
  }

  setTheme(theme: 'dark' | 'light') {
    this.host.setTheme(theme)
  }

  onZoomChanged() {
    this.host.onZoomChanged()
  }

  /** 单窗口模式：内置浏览器页盖到主窗口上，播放页暂停（docs 9.3） */
  coveredByBrowser() {
    if (this.host.mode === 'single') this.host.setCoveredByBrowser(true)
  }

  /** 单窗口模式：内置浏览器页关闭 / 收起后恢复主窗口的遮罩、交通灯和焦点（docs 17.8），播放页继续播放 */
  restoreAfterBrowser() {
    if (this.host.mode !== 'single') return
    this.host.setCoveredByBrowser(false)
    const main = getMainWindow()
    if (!main) return
    this.host.restoreTrafficLight()
    setMainCovered(this.host.state.shown)
    this.host.onMainFocus()
    // 视图移除后强制重绘被盖住的页面，否则可能停留在黑屏 / 旧画面
    const revealed = this.host.state.shown ? (this.host.contents() ?? main.webContents) : main.webContents
    if (!this.host.state.shown) revealed.focus()
    revealed.invalidate()
    setTimeout(() => {
      if (!revealed.isDestroyed()) revealed.invalidate()
    }, 50)
  }

  onSwitching(fn: (switching: boolean) => void) {
    this.listeners.add(fn)
  }

  private emit(v: boolean) {
    for (const fn of this.listeners) fn(v)
  }

  /** 关闭后按新模式重新打开，不在两种承载方式之间迁移 webContents */
  async switchMode(mode: WindowMode): Promise<ModeSwitchResult> {
    if (mode !== 'multi' && mode !== 'single') return { ok: false, reason: 'invalid' }
    if (this.switching) return { ok: false, reason: 'busy' }
    if (mode === this.host.mode) return { ok: true }
    this.switching = true
    this.emit(true)
    const from = this.host.mode
    try {
      const resume = await this.host.readResume()
      await this.host.destroy()
      this.host = this.create(mode)
      this.persistMode(mode)
      if (resume) {
        try {
          await this.host.open(withStartTime(resume.url, resume.t), {
            reason: 'mode-switch',
            startPaused: resume.paused,
            noMini: true,
          })
        } catch (e) {
          log.error('[mode] reopen failed', e) // 设置已经生效，用户可以重新打开视频
        }
      }
      log.info(`[mode] switched ${from} → ${mode}${resume ? ` (resume t=${resume.t}s paused=${resume.paused})` : ''}`)
      track('switch_window_mode', { window_mode: mode })
      return { ok: true }
    } catch (e) {
      log.error('[mode] switch failed', e)
      return { ok: false, reason: 'error' }
    } finally {
      this.switching = false
      this.emit(false)
    }
  }
}

import type { PlayerPageState } from '../../shared/ipc'
import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, isEditable, onReady } from '../shared/dom'
import { installAdblock } from '../shared/adblock'
import { jsb, logToMain } from '../shared/jsb'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { SEL } from '../shared/selectors'
import { watchTheme } from '../shared/theme'
import controlsCss from '../shared/css/controls.css?inline'
import fixedButtonsCss from '../shared/css/fixed-buttons.css?inline'
import playerCss from '../shared/css/player.css?inline'
import scrollbarCss from '../shared/css/scrollbar.css?inline'
import zoomTipCss from '../shared/css/zoom-tip.css?inline'
import { initZoom } from '../shared/zoom'
import { initZoomTip } from '../shared/zoom-tip'
import { initAdFallback } from './ad-fallback'
import { initBar } from './bar'
import { initPlayerHeader } from './header'
import { initCornerPlayer } from './corner-player'
import { initNavSplit } from './nav-split'
import { toggleTheater } from './theater'
import { watchTitle } from './title'
import { initPlayerToTop } from './to-top'

/**
 * 播放页（docs 8）。由 src/preload/player.ts 在 jsb 安装后调用。
 * about:blank（关闭后的播放页）和非 YouTube 页面不注入。
 */
export function startPlayerPage() {
  if (!isYouTubeHost(location.hostname)) return
  const platform = jsb.platform
  const token = randomToken()
  installNavHook(token, 'player')
  // 广告屏蔽（ad-block 4.1）：主世界 hook 要抢在 YouTube 脚本之前，放在顶层；L3 兜底等播放器出现后监听
  installAdblock()
  initAdFallback()

  // 顶层 insertCSS：masthead 第一次出现时就已经是 display: none，不会闪（docs 3 第 4 条）
  jsb.insertCSS(scrollbarCss)
  jsb.insertCSS(playerCss)
  jsb.insertCSS(fixedButtonsCss)
  jsb.insertCSS(zoomTipCss)
  jsb.insertCSS(platform.css)
  if (platform.hasWindowControls) jsb.insertCSS(controlsCss)
  htmlClass(platform.isMacUi ? 'ytdc-mac' : 'ytdc-win', true)
  initZoom()
  initZoomTip()
  // 右下角"回到顶部"（docs 8.11）
  initPlayerToTop()
  // 播放器整块滚出可视区后的右下角小播放器（theater 4.2）
  const corner = initCornerPlayer()

  let state: PlayerPageState = { embedded: false, pinned: false, mini: false, float: false, shrinking: false, startPaused: false, covered: false }
  let header: ReturnType<typeof initPlayerHeader> | null = null
  let bar: ReturnType<typeof initBar> | null = null
  let startPausedConsumed = false

  // Shorts 页同时存在一个隐藏的 #movie_player（0×0），按页面类型选播放器（M0 第 5 项实测）
  const isShorts = () => location.pathname.startsWith('/shorts/')
  const mainPlayer = () =>
    isShorts()
      ? (document.querySelector(SEL.shortsPlayer) ?? document.querySelector(SEL.player))
      : (document.querySelector(SEL.player) ?? document.querySelector(SEL.shortsPlayer))
  const mainVideo = () =>
    isShorts()
      ? (document.querySelector<HTMLVideoElement>(SEL.shortsVideo) ?? document.querySelector<HTMLVideoElement>(SEL.playerVideo))
      : (document.querySelector<HTMLVideoElement>(SEL.playerVideo) ?? document.querySelector<HTMLVideoElement>(SEL.shortsVideo))

  /**
   * 小窗按视频比例锁定窗口，视频始终铺满播放器（cover 裁切）：刚进小窗、缩放动画、退出小窗后窗口已经放大
   * 但页面还没切回正常布局的短暂瞬间，YouTube 仍按旧尺寸摆视频，会露出页面底色或缩在角落，这里都用同一套遮住。
   * 悬浮窗固定 16:9、可能长期和视频比例不一致，只在切换过程中（shrinking）铺满，静止后保留原本的黑边。
   */
  const syncCover = () => {
    htmlClass('ytdc-cover', state.mini || (state.float && state.shrinking))
  }

  /** 小窗、悬浮窗：给播放器加铺满类名，再派发一次 resize 让播放器按新尺寸布局（docs 3 第 11 条） */
  let filled: Element | null = null
  const applyLayout = () => {
    const fill = state.mini || state.float
    htmlClass('ytdc-mini', state.mini)
    htmlClass('ytdc-float', state.float)
    const player = fill ? mainPlayer() : null
    if (filled && filled !== player) filled.classList.remove('ytdc-fill-player')
    if (player) player.classList.add('ytdc-fill-player')
    filled = player
    window.dispatchEvent(new Event('resize'))
    // 小窗 / 悬浮窗里 YouTube 的布局可能有残留滚动（Shorts 容器更宽），会把铺满的播放器顶偏
    if (fill) {
      const reset = () => {
        window.scrollTo(0, 0)
        const scroller = document.querySelector<HTMLElement>('#shorts-container')
        if (scroller) scroller.scrollLeft = 0
      }
      reset()
      requestAnimationFrame(reset)
    }
  }

  const applyState = (next: PlayerPageState) => {
    const coverChanged = next.covered !== state.covered
    const floatExited = state.float && !next.float
    const miniExited = state.mini && !next.mini
    const layoutChanged = next.mini !== state.mini || next.float !== state.float
    state = next
    htmlClass('ytdc-embedded', state.embedded)
    header?.setState(state)
    bar?.setState(state)
    // 先撤掉右下角小播放器，再让小窗 / 悬浮窗的铺满样式接管播放器
    corner.setState(state)
    if (layoutChanged) applyLayout()
    // 小窗 / 悬浮窗的铺满状态跟着 player:state 变化
    syncCover()
    if (floatExited) {
      // 悬浮窗恢复铺满：主进程先隐藏页面内容再放大视图。等完整布局渲染两帧（再加一点余量）后
      // 通知主进程显示，避免放大后在左上角闪出悬浮窗的旧画面（docs 9.7 第 4 条）
      const ready = () => jsb.send('player:float-exit-ready')
      if (document.visibilityState === 'visible') {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ready, 120)))
      } else ready()
    }
    if (miniExited) {
      // 退出小窗：主进程先隐藏页面内容再恢复窗口。等正常布局渲染两帧（再加一点余量）后
      // 通知主进程显示，避免放大后在窗口左上角闪出小窗的旧画面
      const ready = () => jsb.send('player:mini-exit-ready')
      if (document.visibilityState === 'visible') {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ready, 120)))
      } else ready()
    }
    if (state.startPaused && !startPausedConsumed) {
      startPausedConsumed = true
      armStartPaused()
    }
    if (coverChanged) applyCovered()
  }

  /**
   * 单窗口模式被内置浏览器页盖住（docs 9.3）：正在播放的暂停；露出来后只继续由这里暂停的，
   * 用户自己暂停的保持暂停。盖住期间开始的播放（页面在盖住时加载完自动播放）也暂停，露出来后继续。
   */
  let pausedByCover = false
  function applyCovered() {
    const v = mainVideo()
    if (state.covered) {
      if (v && !v.paused && !v.ended) {
        pausedByCover = true
        v.pause()
      }
    } else if (pausedByCover) {
      pausedByCover = false
      if (v && v.paused && !v.ended) void v.play().catch(() => {})
    }
  }
  document.addEventListener(
    'playing',
    (e) => {
      const v = e.target
      if (!state.covered || !(v instanceof HTMLVideoElement) || v !== mainVideo()) return
      pausedByCover = true
      v.pause()
    },
    true,
  )

  /**
   * 窗口模式切换后恢复：原来是暂停的，页面开始播放时立即暂停（docs 9.1 第 6 步）。
   * 实测 YouTube 起播阶段被暂停后会再次自动播放，所以在 8s 内、用户没有操作过页面时，每次开始播放都暂停。
   */
  function armStartPaused() {
    const until = Date.now() + 8000
    let userActed = false
    const onUser = () => (userActed = true)
    const onPlaying = (e: Event) => {
      const v = e.target
      if (!(v instanceof HTMLVideoElement) || v !== mainVideo()) return
      if (userActed || Date.now() > until) return cleanup()
      v.pause()
    }
    const cleanup = () => {
      document.removeEventListener('playing', onPlaying, true)
      window.removeEventListener('pointerdown', onUser, true)
      window.removeEventListener('keydown', onUser, true)
    }
    document.addEventListener('playing', onPlaying, true)
    window.addEventListener('pointerdown', onUser, true)
    window.addEventListener('keydown', onUser, true)
    setTimeout(cleanup, 8000)
    const v = mainVideo()
    if (v && !v.paused) v.pause()
  }

  jsb.on('player:state', applyState)
  jsb.on('player:hover', (h) => bar?.setHover(h))
  jsb.on('window:state', (s) => htmlClass('ytdc-fullscreen', s.fullscreen))

  // 播放器全屏走 HTML Fullscreen API：隐藏客户端 header
  document.addEventListener('fullscreenchange', () => htmlClass('ytdc-html-fullscreen', !!document.fullscreenElement))

  // 视频宽高比（小窗锁定比例）：捕获阶段监听 loadedmetadata
  document.addEventListener(
    'loadedmetadata',
    (e) => {
      const v = e.target
      if (!(v instanceof HTMLVideoElement) || v !== mainVideo()) return
      if (v.videoWidth > 0 && v.videoHeight > 0) jsb.send('player:video-ratio', v.videoWidth / v.videoHeight)
    },
    true,
  )

  // 快捷键（docs 8.9、7.11）：A 回到主界面，B 切到下一个打开着的页面，S 小窗，Esc 退出小窗，
  // X 同 YouTube 的 T 切换剧场模式（theater 4.3），i 拦截（YouTube 页内小窗与客户端小窗冲突）；
  // Ctrl+Tab 由主进程的 before-input-event 处理
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return
      const k = e.key
      let handled = true
      if (k === 'a' || k === 'A') jsb.send('player:go-main')
      else if (k === 'b' || k === 'B') {
        if (!e.repeat) jsb.send('window:switch')
      }
      else if (k === 's' || k === 'S') jsb.send('player:toggle-mini')
      else if (k === 'Escape' && state.mini && !document.fullscreenElement) jsb.send('player:exit-mini')
      else if (k === 'x' || k === 'X') {
        // 小窗、悬浮窗里播放器铺满窗口，没有剧场模式可切；Shorts 没有剧场模式，只拦截。
        // 按住不放时只切一次，否则会来回切换
        if (!e.repeat && !state.mini && !state.float && !isShorts()) toggleTheater(e)
      }
      else if (k === 'i' || k === 'I') {
        /* 拦截 */
      } else handled = false
      if (handled) {
        e.stopImmediatePropagation()
        e.preventDefault()
      }
    },
    true,
  )

  onReady(() => {
    header = initPlayerHeader()
    bar = initBar()
    header.setState(state)
    bar.setState(state)
    watchTitle((t) => {
      header?.setTitle(t)
      bar?.setTitle(t)
    })
    initNavSplit(token)
    watchTheme(() => {})
    // YouTube 播放器报错（如"出了点问题"）写进日志，便于排查（docs 13.6）。每个视频只记一次。
    let reported = ''
    setInterval(() => {
      const err = document.querySelector<HTMLElement>(`${SEL.player} .ytp-error`)
      if (!err || err.offsetParent === null) return
      const key = `${location.pathname}${location.search}`
      if (key === reported) return
      reported = key
      const v = mainVideo()
      // 带上广告屏蔽开关，方便对比开关前后的播放错误（ad-block 5.5）
      const adBlock = platform.adBlock.enabled ? 'on' : 'off'
      logToMain('warn', `youtube player error at t=${Math.round(v?.currentTime ?? 0)}s (adBlock ${adBlock}): ${err.innerText.split('\n')[0]?.slice(0, 80)}`)
    }, 3000)
    // YouTube 页内切换视频后播放器节点可能重建，小窗、悬浮窗期间重新挂铺满类名
    document.addEventListener('yt-navigate-finish', () => {
      if (state.mini || state.float) applyLayout()
    })
  })
}

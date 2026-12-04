import { webFrame } from 'electron'
import type { PlayerPageState } from '../../shared/ipc'
import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, isEditable, onReady } from '../shared/dom'
import { logToMain, on, send } from '../shared/ipc'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { HAS_WINDOW_CONTROLS, IS_MAC_UI, PLATFORM_CSS } from '../shared/platform'
import { SEL } from '../shared/selectors'
import { watchTheme } from '../shared/theme'
import controlsCss from '../shared/css/controls.css?inline'
import playerCss from '../shared/css/player.css?inline'
import { initBar } from './bar'
import { initPlayerHeader } from './header'
import { initNavSplit } from './nav-split'
import { watchTitle } from './title'

/**
 * 播放页 preload（docs 8）。about:blank（关闭后的播放页）和非 YouTube 页面不注入。
 */
if (isYouTubeHost(location.hostname)) {
  const token = randomToken()
  installNavHook(token, 'player')

  // 顶层 insertCSS：masthead 第一次出现时就已经是 display: none，不会闪（docs 3 第 4 条）
  webFrame.insertCSS(playerCss)
  webFrame.insertCSS(PLATFORM_CSS)
  if (HAS_WINDOW_CONTROLS) webFrame.insertCSS(controlsCss)
  htmlClass(IS_MAC_UI ? 'ytdc-mac' : 'ytdc-win', true)

  let state: PlayerPageState = { embedded: false, pinned: false, mini: false, float: false, startPaused: false }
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
  }

  const applyState = (next: PlayerPageState) => {
    const layoutChanged = next.mini !== state.mini || next.float !== state.float
    state = next
    htmlClass('ytdc-embedded', state.embedded)
    header?.setState(state)
    bar?.setState(state)
    if (layoutChanged) applyLayout()
    if (state.startPaused && !startPausedConsumed) {
      startPausedConsumed = true
      armStartPaused()
    }
  }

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

  on('player:state', applyState)
  on('player:hover', (h) => bar?.setHover(h))
  on('window:state', (s) => htmlClass('ytdc-fullscreen', s.fullscreen))

  // 播放器全屏走 HTML Fullscreen API：隐藏客户端 header
  document.addEventListener('fullscreenchange', () => htmlClass('ytdc-html-fullscreen', !!document.fullscreenElement))

  // 视频宽高比（小窗锁定比例）：捕获阶段监听 loadedmetadata
  document.addEventListener(
    'loadedmetadata',
    (e) => {
      const v = e.target
      if (!(v instanceof HTMLVideoElement) || v !== mainVideo()) return
      if (v.videoWidth > 0 && v.videoHeight > 0) send('player:video-ratio', v.videoWidth / v.videoHeight)
    },
    true,
  )

  // 快捷键（docs 8.9）：A 回到主界面，S 小窗，Esc 退出小窗，i 拦截（YouTube 页内小窗与客户端小窗冲突）
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return
      const k = e.key
      let handled = true
      if (k === 'a' || k === 'A') send('player:go-main')
      else if (k === 's' || k === 'S') send('player:toggle-mini')
      else if (k === 'Escape' && state.mini && !document.fullscreenElement) send('player:exit-mini')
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
      logToMain('warn', `youtube player error at t=${Math.round(v?.currentTime ?? 0)}s: ${err.innerText.split('\n')[0]?.slice(0, 80)}`)
    }, 3000)
    // YouTube 页内切换视频后播放器节点可能重建，小窗、悬浮窗期间重新挂铺满类名
    document.addEventListener('yt-navigate-finish', () => {
      if (state.mini || state.float) applyLayout()
    })
  })
}

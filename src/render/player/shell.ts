import type { PlayerPageState } from '../../shared/ipc'
import { htmlClass, isEditable, onReady } from '../shared/dom'
import { jsb } from '../shared/jsb'
import { createPlaybackHold } from '../shared/playback-hold'
import { initBar } from './bar'
import { initPlayerHeader } from './header'

/**
 * 播放页里和页面内容无关的部分（specs/2026-12-17-download-videos.md 11.3，从 player/index.ts 拆出）：
 * 状态、header、悬浮条、小窗和悬浮窗布局、悬浮窗恢复和退出小窗的握手、startPaused、covered / hidden 暂停、客户端快捷键。
 * YouTube 播放页（player/index.ts）和本地播放页（player/local.ts）各提供一个媒体适配器。
 */
export interface MediaAdapter {
  /** 当前的 <video>，用于暂停、续播、读取宽高比 */
  video(): HTMLVideoElement | null
  /** 小窗、悬浮窗时加 ytdc-fill-player 的元素 */
  fillTarget(): Element | null
  /** player:state 变化、布局切换之前（YouTube：先撤掉右下角小播放器，再让小窗 / 悬浮窗的铺满样式接管播放器） */
  beforeLayout?(state: PlayerPageState): void
  /** 小窗 / 悬浮窗布局切换之后（YouTube：重置 Shorts 容器的残留滚动） */
  afterLayout?(fill: boolean): void
  /** 客户端快捷键（A、B、S、Esc、G）之外的按键，返回 true 表示已处理 */
  onKey?(e: KeyboardEvent, state: PlayerPageState): boolean
  /** header 右侧、固定按钮左边的按钮（YouTube：下载；本地：在线观看） */
  headerButtons?(): HTMLElement[]
}

export interface PlayerShell {
  state(): PlayerPageState
  setTitle(text: string): void
  /** 播放器节点重建后（YouTube 页内切换视频）重新挂铺满类名 */
  applyLayout(): void
  onState(fn: (state: PlayerPageState) => void): void
}

export function startPlayerShell(adapter: MediaAdapter): PlayerShell {
  let state: PlayerPageState = { embedded: false, pinned: false, mini: false, float: false, shrinking: false, startPaused: false, covered: false, hidden: false }
  let header: ReturnType<typeof initPlayerHeader> | null = null
  let bar: ReturnType<typeof initBar> | null = null
  let startPausedConsumed = false
  let title = ''
  const listeners: ((s: PlayerPageState) => void)[] = []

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
    const target = fill ? adapter.fillTarget() : null
    if (filled && filled !== target) filled.classList.remove('ytdc-fill-player')
    if (target) target.classList.add('ytdc-fill-player')
    filled = target
    window.dispatchEvent(new Event('resize'))
    adapter.afterLayout?.(fill)
  }

  /**
   * 单窗口模式被内置浏览器页盖住（docs 9.3）、老板键隐藏了窗口（boss-key 3.3）：正在播放的暂停，
   * 原因解除后只继续由这里暂停的，用户自己暂停的保持暂停
   */
  const hold = createPlaybackHold(() => adapter.video())

  const applyState = (next: PlayerPageState) => {
    const floatExited = state.float && !next.float
    const miniExited = state.mini && !next.mini
    const layoutChanged = next.mini !== state.mini || next.float !== state.float
    state = next
    htmlClass('ytdc-embedded', state.embedded)
    header?.setState(state)
    bar?.setState(state)
    adapter.beforeLayout?.(state)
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
    hold.set('covered', state.covered)
    hold.set('hidden', state.hidden)
    for (const fn of listeners) fn(state)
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
      if (!(v instanceof HTMLVideoElement) || v !== adapter.video()) return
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
    const v = adapter.video()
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
      if (!(v instanceof HTMLVideoElement) || v !== adapter.video()) return
      if (v.videoWidth > 0 && v.videoHeight > 0) jsb.send('player:video-ratio', v.videoWidth / v.videoHeight)
    },
    true,
  )

  // 快捷键（docs 8.9、7.11）：A 回到主界面，B 切到下一个打开着的页面，S 小窗，Esc 退出小窗，
  // G 最大化 / 退出最大化（docs 7.16）；其它按键交给适配器（YouTube 的 X、i，本地播放页的播放控制）。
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
      } else if (k === 's' || k === 'S') jsb.send('player:toggle-mini')
      else if (k === 'Escape' && state.mini && !document.fullscreenElement) jsb.send('player:exit-mini')
      else if (k === 'g' || k === 'G') {
        // 小窗、播放器全屏时只拦截（主进程按窗口全屏、小窗再判断一次）；
        // 单窗口模式的悬浮窗算在主界面上，最大化主窗口。长按只切一次
        if (!e.repeat && !state.mini && !document.fullscreenElement) jsb.send('window:toggle-maximize')
      } else handled = adapter.onKey?.(e, state) ?? false
      if (handled) {
        e.stopImmediatePropagation()
        e.preventDefault()
      }
    },
    true,
  )

  onReady(() => {
    header = initPlayerHeader({ extra: adapter.headerButtons?.() ?? [] })
    bar = initBar()
    header.setState(state)
    bar.setState(state)
    if (title) {
      header.setTitle(title)
      bar.setTitle(title)
    }
  })

  return {
    state: () => state,
    setTitle(text) {
      title = text
      header?.setTitle(text)
      bar?.setTitle(text)
    },
    applyLayout,
    onState(fn) {
      listeners.push(fn)
    },
  }
}

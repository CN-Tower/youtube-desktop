import { downloadTarget } from '../../shared/download'
import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, onReady } from '../shared/dom'
import { installAdblock } from '../shared/adblock'
import { jsb, logToMain } from '../shared/jsb'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { SEL } from '../shared/selectors'
import { watchTheme } from '../shared/theme'
import controlsCss from '../shared/css/controls.css?inline'
import fixedButtonsCss from '../shared/css/fixed-buttons.css?inline'
import downloadButtonCss from '../shared/css/download-button.css?inline'
import playerCss from '../shared/css/player.css?inline'
import scrollbarCss from '../shared/css/scrollbar.css?inline'
import zoomTipCss from '../shared/css/zoom-tip.css?inline'
import { initZoom } from '../shared/zoom'
import { initZoomTip } from '../shared/zoom-tip'
import { createPlayerDownloadButton } from '../download/player-button'
import { initGamepad } from '../gamepad'
import { playerProfile } from '../gamepad/player'
import { initAdFallback } from './ad-fallback'
import { initCornerPlayer } from './corner-player'
import { isLocalPlayerPage, startLocalPlayerPage } from './local'
import { initNavSplit } from './nav-split'
import { startPlayerShell } from './shell'
import { toggleTheater } from './theater'
import { cleanTitle, watchTitle } from './title'
import { initPlayerToTop } from './to-top'

/**
 * 播放页（docs 8）。由 src/preload/player.ts 在 jsb 安装后调用。
 * 本地播放页（已下载的视频，specs/2026-12-17-download-videos.md 11.3）交给 startLocalPlayerPage；
 * about:blank（关闭后的播放页）和非 YouTube 页面不注入。
 * 状态、header、小窗 / 悬浮窗、客户端快捷键这些和页面内容无关的部分在 shell.ts，这里只放 YouTube 相关的部分。
 */
export function startPlayerPage() {
  if (isLocalPlayerPage()) return startLocalPlayerPage()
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
  jsb.insertCSS(downloadButtonCss)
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

  // header 的下载按钮（specs/2026-12-17-download-videos.md 9.1）
  let download: ReturnType<typeof createPlayerDownloadButton> | null = null
  let title = ''

  const shell = startPlayerShell({
    video: mainVideo,
    fillTarget: mainPlayer,
    // 先撤掉右下角小播放器，再让小窗 / 悬浮窗的铺满样式接管播放器
    beforeLayout: (s) => {
      corner.setState(s)
      if (s.mini || s.float) download?.close()
    },
    // 小窗 / 悬浮窗里 YouTube 的布局可能有残留滚动（Shorts 容器更宽），会把铺满的播放器顶偏
    afterLayout: (fill) => {
      if (!fill) return
      const reset = () => {
        window.scrollTo(0, 0)
        const scroller = document.querySelector<HTMLElement>('#shorts-container')
        if (scroller) scroller.scrollLeft = 0
      }
      reset()
      requestAnimationFrame(reset)
    },
    // X 同 YouTube 的 T 切换剧场模式（theater 4.3），i 拦截（YouTube 页内小窗与客户端小窗冲突）
    onKey: (e, s) => {
      const k = e.key
      if (k === 'x' || k === 'X') {
        // 小窗、悬浮窗里播放器铺满窗口，没有剧场模式可切；Shorts 没有剧场模式，只拦截。
        // 按住不放时只切一次，否则会来回切换
        if (!e.repeat && !s.mini && !s.float && !isShorts()) toggleTheater(e)
        return true
      }
      return k === 'i' || k === 'I'
    },
    headerButtons: () => {
      download = createPlayerDownloadButton({ title: () => title || cleanTitle(document.title), target: () => downloadTarget(location.href) })
      return [download.button]
    },
  })

  // 手柄（specs/2026-12-17-gamepad.md 9.4）：主进程指定这个页面响应时才轮询
  initGamepad(playerProfile({ state: () => shell.state(), player: mainPlayer, video: mainVideo }))

  onReady(() => {
    watchTitle((text) => {
      title = text
      shell.setTitle(text)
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
      const s = shell.state()
      if (s.mini || s.float) shell.applyLayout()
    })
  })
}

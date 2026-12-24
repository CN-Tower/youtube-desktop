import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, isEditable, onReady, whenBody, whenRoot } from '../shared/dom'
import { installAdblock } from '../shared/adblock'
import { jsb } from '../shared/jsb'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { createPlaybackHold } from '../shared/playback-hold'
import { currentTheme, watchTheme } from '../shared/theme'
import { buildWindowControls } from '../shared/window-controls'
import controlsCss from '../shared/css/controls.css?inline'
import fixedButtonsCss from '../shared/css/fixed-buttons.css?inline'
import downloadButtonCss from '../shared/css/download-button.css?inline'
import homeGridCss from '../shared/css/home-grid.css?inline'
import mainCss from '../shared/css/main.css?inline'
import scrollbarCss from '../shared/css/scrollbar.css?inline'
import zoomTipCss from '../shared/css/zoom-tip.css?inline'
import { initZoom } from '../shared/zoom'
import { initZoomTip } from '../shared/zoom-tip'
import { initFixedButtons } from './fixed-buttons'
import { initHomeGridCheck, initHomeSkeletonColumns, installHomeGridHook } from './home-grid'
import { initNav } from './masthead'
import { initMediaBlock } from './media-block'
import { createSettingsModal } from '../settings/mount'
import { initVideoIntercept } from './video-intercept'
import { initOfflinePage, isOfflinePage } from './offline'
import { attachMainDownloadProgress } from '../download/main-button'
import { createDownloadsModal } from '../downloads'
import { initShortsOpen } from './shorts-open'
import { initPatchAppliedTip, initVersionLabel } from './version'
import { SEL } from '../shared/selectors'
import { initGamepad } from '../gamepad'
import { mainProfile } from '../gamepad/main'

/**
 * 主窗口页面（docs 7.2）。由 src/preload/main.ts 在 jsb 安装后调用。
 * 在 YouTube 页面和本地页面（启动页、网络错误提示页）上生效；登录页（accounts.google.com 等）不注入任何东西。
 */
export function startMainPage() {
  const platform = jsb.platform
  const onYouTube = isYouTubeHost(location.hostname)
  const onLocalPage = !onYouTube && isOfflinePage()
  if (!onYouTube && !onLocalPage) return

  // 1. 主世界 hook：要在 YouTube 脚本执行前完成，放在顶层
  const token = onYouTube ? randomToken() : ''
  if (onYouTube) {
    installNavHook(token, 'main')
    installHomeGridHook()
    // 广告屏蔽：裁剪数据的 hook 和隐藏广告位的样式（ad-block 4.1），开关关闭时不装
    installAdblock()
    // 首页加载骨架的列数要在骨架首帧前算好（home-grid 5.6）
    initHomeSkeletonColumns()
  }

  // 2. 样式：顶层 insertCSS 即可生效，首帧就是让位后的布局
  jsb.insertCSS(scrollbarCss)
  jsb.insertCSS(mainCss)
  jsb.insertCSS(homeGridCss)
  jsb.insertCSS(fixedButtonsCss)
  jsb.insertCSS(downloadButtonCss)
  jsb.insertCSS(zoomTipCss)
  jsb.insertCSS(platform.css)
  if (platform.hasWindowControls) jsb.insertCSS(controlsCss)

  // 3. 平台类名；窗口缩放（docs 17.7）：--ytdc-zoom 与缩放提示
  htmlClass(platform.isMacUi ? 'ytdc-mac' : 'ytdc-win', true)
  initZoom()
  const showTip = initZoomTip()
  // 左下角版本号
  initVersionLabel()

  jsb.on('window:state', (s) => htmlClass('ytdc-fullscreen', s.fullscreen))
  jsb.on('main:covered', (covered) => htmlClass('ytdc-main-covered', covered))
  if (onYouTube) {
    // 老板键（boss-key 3.3）：主界面只有 Shorts 会播放（其它视频由 media-block 禁止），隐藏时暂停、显示后继续
    const hold = createPlaybackHold(() =>
      location.pathname.startsWith('/shorts/') ? document.querySelector<HTMLVideoElement>(SEL.shortsVideo) : null,
    )
    jsb.on('main:hidden', (hidden) => hold.set('hidden', hidden))
  }

  // 手柄（specs/2026-12-17-gamepad.md）：主进程指定这个页面响应时才轮询。在设置 modal 之前初始化：
  // 它的键盘监听要排在 modal 的拦截前面，modal 打开时按键盘也能隐藏焦点框
  initGamepad(
    mainProfile({
      openSettings: () => {
        returnTo = null
        downloads.close()
        modal.open()
      },
    }),
  )

  // 4. 五个按钮、设置 modal、三键：<html> 一出现就挂上，页面加载中也可用。
  // 键盘拦截要在页面脚本之前注册，所以 modal 在顶层创建，首次打开时才挂载
  let returnTo: HTMLElement | null = null
  const modal = createSettingsModal({
    onOpenChange: (open) => {
      nav.setSettingsPressed(open)
      jsb.send('settings:visible', open)
    },
    returnFocus: () => returnTo ?? nav.settingsButton(),
    onSwitchWindow: () => jsb.send('window:switch'),
    onToggleMaximize: () => jsb.send('window:toggle-maximize'),
  })
  // 下载管理（specs/2026-12-17-download-videos.md 10.3）：和设置 modal 一样挂在主页面上，YouTube 自己的 header 保持原样
  const downloads = createDownloadsModal({
    onOpenChange: (open) => nav.setDownloadsPressed(open),
    returnFocus: () => nav.downloadsButton(),
    onSwitchWindow: () => jsb.send('window:switch'),
    onToggleMaximize: () => jsb.send('window:toggle-maximize'),
    // 下载管理 footer 的"下载设置"：设置 modal 直接打开到"下载"分组，关闭后焦点回到设置按钮
    onOpenSettings: () => {
      returnTo = null
      modal.open('download')
    },
  })
  const nav = initNav({
    dock: onYouTube,
    onSettings: () => {
      returnTo = null
      // 从下载管理里打开设置：先收起下载管理，两层 modal 不叠在一起
      downloads.close()
      modal.toggle()
    },
    onDownloads: () => {
      if (downloads.isOpen()) return downloads.close()
      // 打开走主进程（统计 open_downloads_page，entry 为 bubble：header 的下载按钮），主进程再推 download:open 回来
      jsb.send('download:open-page', { entry: 'bubble' })
    },
    onTheme: () => {
      // 切换主界面主题（固定浅色 / 深色）；系统跟随在设置里选
      const next = currentTheme() === 'dark' ? 'light' : 'dark'
      void jsb.invoke('settings:set', { mainTheme: next })
    },
  })
  // 下载按钮上的进度环（specs/2026-12-17-download-videos.md 9.2）
  attachMainDownloadProgress(nav.downloadsButton())
  // 快捷键 ⌘⇧J / Ctrl+Shift+J、播放页弹层的"下载管理"、通知、设置里的"管理"：主进程推送打开
  jsb.on('download:open', (p) => {
    if (modal.isOpen()) modal.close()
    downloads.open(p?.focus)
  })
  // 右下角"打开播放页"、"回到顶部"悬浮按钮（docs 7.10）
  initFixedButtons()
  // Shorts 右上角"在播放页中打开"（docs 7.14）
  if (onYouTube) initShortsOpen()
  jsb.on('settings:open', (p) => {
    returnTo = null
    // 设置里的"管理"会再打开下载管理，两层 modal 不叠在一起
    downloads.close()
    modal.open(p?.tab)
  })

  // B：切到播放页（docs 7.11）；G：最大化 / 退出最大化（docs 7.16）；Ctrl+Tab 由主进程的 before-input-event 处理。
  // 注册在设置 modal 之后，modal 打开时由它先吞掉按键
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const isB = e.key === 'b' || e.key === 'B'
      const isG = e.key === 'g' || e.key === 'G'
      if (!isB && !isG) return
      // 搜索框、评论框等输入位置不响应单字母快捷键
      if (isEditable(e.target)) return
      e.stopImmediatePropagation()
      e.preventDefault()
      // 长按只处理一次，否则最大化会来回切换；Shorts 等页面全屏时 G 不处理（主进程按窗口全屏再判断一次）
      if (e.repeat) return
      if (isB) jsb.send('window:switch')
      else if (!document.fullscreenElement) jsb.send('window:toggle-maximize')
    },
    true,
  )

  whenRoot(() => {
    // 本地页面（启动页、网络错误提示页）使用主界面主题，首帧、窗口底色一致（docs 11.3）
    if (onLocalPage) document.documentElement.toggleAttribute('dark', platform.theme === 'dark')
    // 三键要挂在 body 里：挂在 <html> 下（body 之外）时 Chromium 不会把它的 no-drag 从 masthead
    // 拖拽区域里减掉，按钮会被当成标题栏，没有 hover、点击变成拖动窗口（Windows 三键点不了）
    if (platform.hasWindowControls) whenBody(() => document.body.append(buildWindowControls('fixed')))
    // 主题按钮的图标跟随当前主题
    watchTheme((t) => nav.setTheme(t))
    nav.setTheme(currentTheme())
  })

  // macOS 双击 header 空白处（docs 7.6）
  if (platform.isMacUi) {
    document.addEventListener('dblclick', (e) => {
      const t = e.target as Element | null
      if (!t) return
      const container = t.closest('ytd-masthead #container, #ytdc-header')
      if (!container) return
      // #center / #end 里的空白和 logo 区域是可以拖动的 header 空隙，只排除里面的控件（docs 7.6）
      const inLogo = !!t.closest('#logo')
      if (!inLogo && t.closest('#guide-button, yt-searchbox, #voice-search-button, #ytdc-nav, button, a, input, ytd-topbar-menu-button-renderer, ytd-button-renderer, ytd-notification-topbar-button-renderer')) return
      jsb.send('window:titlebar-dblclick')
    })
  }

  if (onLocalPage) {
    initOfflinePage((tab, from) => {
      // 网络错误提示页的"打开网络设置"预设选中"自定义"代理，用户填好地址点"应用"后才保存
      modal.open(tab, { proxyMode: 'custom' })
      returnTo = from
    })
  } else {
    // 5. DOMContentLoaded 之后
    onReady(() => {
      // 不属于 YouTube 应用的页面（没有默认 header）：交给内置浏览器，主窗口退回（docs 17.8）
      if (!document.querySelector(SEL.app)) {
        jsb.send('main:non-app-page')
        return
      }
      initVideoIntercept(token)
      initMediaBlock()
      // 首页列数没有按规则生效时告警（home-grid 5.4）
      initHomeGridCheck()
      // 增量更新后第一次启动：提示"版本已更新到 vx"（docs/updater-patch.md）
      initPatchAppliedTip(showTip)
    })
  }
}

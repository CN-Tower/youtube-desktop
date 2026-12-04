import { webFrame } from 'electron'
import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, onReady, whenRoot } from '../shared/dom'
import { on, send } from '../shared/ipc'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { HAS_WINDOW_CONTROLS, IS_MAC_UI, PLATFORM_CSS } from '../shared/platform'
import { currentTheme, watchTheme } from '../shared/theme'
import { buildWindowControls } from '../shared/window-controls'
import controlsCss from '../shared/css/controls.css?inline'
import mainCss from '../shared/css/main.css?inline'
import { initNav } from './masthead'
import { initMediaBlock } from './media-block'
import { createSettingsModal } from './settings-modal/mount'
import { toggleYouTubeTheme } from './theme-switch'
import { initVideoIntercept } from './video-intercept'
import { initOfflinePage, isOfflinePage } from './offline'

/**
 * 主窗口 preload（docs 7.2）。在 YouTube 页面和本地页面（启动页、网络错误提示页）上生效；
 * 登录页（accounts.google.com 等）不注入任何东西。
 */
const onYouTube = isYouTubeHost(location.hostname)
const onLocalPage = !onYouTube && isOfflinePage()

if (onYouTube || onLocalPage) {
  // 1. 主世界 hook：要在 YouTube 脚本执行前完成，放在顶层
  const token = onYouTube ? randomToken() : ''
  if (onYouTube) installNavHook(token, 'main')

  // 2. 样式：顶层 insertCSS 即可生效，首帧就是让位后的布局
  webFrame.insertCSS(mainCss)
  webFrame.insertCSS(PLATFORM_CSS)
  if (HAS_WINDOW_CONTROLS) webFrame.insertCSS(controlsCss)

  // 3. 平台类名
  htmlClass(IS_MAC_UI ? 'ytdc-mac' : 'ytdc-win', true)

  on('window:state', (s) => htmlClass('ytdc-fullscreen', s.fullscreen))
  on('main:covered', (covered) => htmlClass('ytdc-main-covered', covered))

  // 4. 五个按钮、设置 modal、三键：<html> 一出现就挂上，页面加载中也可用。
  // 键盘拦截要在页面脚本之前注册，所以 modal 在顶层创建，首次打开时才挂载
  let returnTo: HTMLElement | null = null
  const modal = createSettingsModal({
    onOpenChange: (open) => nav.setSettingsPressed(open),
    returnFocus: () => returnTo ?? nav.settingsButton(),
  })
  const nav = initNav({
    dock: onYouTube,
    onSettings: () => {
      returnTo = null
      modal.toggle()
    },
    onTheme: () => {
      // 走 YouTube 自己的"外观"菜单，让它同时更新设置、cookie 和所有组件（docs 7.5）
      void toggleYouTubeTheme()
    },
  })
  on('settings:open', () => {
    returnTo = null
    modal.open()
  })

  whenRoot(() => {
    if (HAS_WINDOW_CONTROLS) document.documentElement.append(buildWindowControls('fixed'))
    // 主题按钮的图标跟随当前主题（包括 YouTube 自己改主题、本地页面跟随系统）
    watchTheme((t) => nav.setTheme(t))
    nav.setTheme(currentTheme())
  })

  // macOS 双击 header 空白处（docs 7.6）
  if (IS_MAC_UI) {
    document.addEventListener('dblclick', (e) => {
      const t = e.target as Element | null
      if (!t) return
      const container = t.closest('ytd-masthead #container, #ytdc-header')
      if (!container) return
      // #center / #end 里的空白和 logo 区域是可以拖动的 header 空隙，只排除里面的控件（docs 7.6）
      const inLogo = !!t.closest('#logo')
      if (!inLogo && t.closest('#guide-button, yt-searchbox, #voice-search-button, #ytdc-nav, button, a, input, ytd-topbar-menu-button-renderer, ytd-button-renderer, ytd-notification-topbar-button-renderer')) return
      send('window:titlebar-dblclick')
    })
  }

  if (onLocalPage) {
    initOfflinePage((tab, from) => {
      modal.open(tab)
      returnTo = from
    })
  } else {
    // 5. DOMContentLoaded 之后
    onReady(() => {
      initVideoIntercept(token)
      initMediaBlock()
    })
  }
}

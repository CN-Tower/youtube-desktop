import { webFrame } from 'electron'
import { isYouTubeHost } from '../../shared/urls'
import { htmlClass, onReady, whenRoot } from '../shared/dom'
import { on, send } from '../shared/ipc'
import { installNavHook, randomToken } from '../shared/main-world-hook'
import { HAS_WINDOW_CONTROLS, IS_MAC_UI, PLATFORM_CSS } from '../shared/platform'
import { watchTheme } from '../shared/theme'
import { buildWindowControls } from '../shared/window-controls'
import controlsCss from '../shared/css/controls.css?inline'
import mainCss from '../shared/css/main.css?inline'
import { initNav } from './masthead'
import { initMediaBlock } from './media-block'
import { createSettingsModal } from './settings-modal/mount'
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

  // 4. 四个按钮、设置 modal、三键：<html> 一出现就挂上，页面加载中也可用。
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
  })
  on('settings:open', () => {
    returnTo = null
    modal.open()
  })
  if (HAS_WINDOW_CONTROLS) whenRoot(() => document.documentElement.append(buildWindowControls('fixed')))

  // macOS 双击 header 空白处（docs 7.6）
  if (IS_MAC_UI) {
    document.addEventListener('dblclick', (e) => {
      const t = e.target as Element | null
      if (!t) return
      const container = t.closest('ytd-masthead #container, #ytdc-header')
      if (!container) return
      if (t.closest('#guide-button, #logo, #center, #end, #ytdc-nav, button, a, input')) return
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
      watchTheme(() => {})
    })
  }
}

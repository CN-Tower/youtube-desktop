import { shell, type WebContents } from 'electron'
import type { Role } from '../shared/ipc'
import { classify, externalRedirectTarget, isShortsUrl } from '../shared/urls'
import { log } from './log'

export interface NavTargets {
  /** 视频地址交给播放页 */
  openVideo(url: string, reason: string): void
  /** 站内非视频地址：在主窗口打开并显示 */
  openInMain(url: string): void
  /** Google 登录页：独立登录窗口 */
  openLogin(url: string): void
  /** 站外 http(s) 页面：内置浏览器窗口（docs 17.8） */
  openInBrowser(url: string): void
}

/** 站外地址中交给内置浏览器还是系统浏览器：http(s) 进内置浏览器，mailto 等交给系统 */
function isBrowserPage(raw: string) {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

const EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:'])

/** shell.openExternal 只允许 https / http / mailto（docs 6.4） */
export function openExternal(url: string) {
  try {
    const u = new URL(url)
    if (!EXTERNAL_PROTOCOLS.has(u.protocol)) {
      log.warn('[nav] blocked external protocol', u.protocol)
      return
    }
    void shell.openExternal(u.toString())
  } catch {
    log.warn('[nav] invalid external url')
  }
}

/**
 * 导航与外链（docs 6.4）：
 * - 主窗口：视频交给播放页（第三层兜底），站内放行，站外用系统浏览器；
 * - 播放页：视频放行（在当前播放页切换），站内其它页面交给主窗口，站外用系统浏览器；
 * - 两者的 Google 登录页（含服务器重定向过去的）都在独立登录窗口打开；
 * - window.open / target=_blank / 修饰键点击：一律 deny，再按地址分流。
 */
export function attachNavGuard(wc: WebContents, role: Role, targets: NavTargets) {
  wc.on('will-navigate', (e) => {
    // 站内 /redirect?q= 中转的站外目标：直接交给内置浏览器，不加载中转页
    const redirected = externalRedirectTarget(e.url)
    if (redirected) {
      e.preventDefault()
      targets.openInBrowser(redirected)
      return
    }
    const { kind, url } = classify(e.url)
    switch (kind) {
      case 'video':
        if (role === 'main') {
          // Shorts 默认留在主窗口，不交给播放页（7.14）
          if (isShortsUrl(url)) return
          e.preventDefault()
          log.warn('[nav] fallback will-navigate hit (main → video)')
          targets.openVideo(url, 'fallback-will-navigate')
        }
        return
      case 'site':
        if (role === 'player') {
          e.preventDefault()
          targets.openInMain(url)
        }
        return
      case 'login':
        e.preventDefault()
        targets.openLogin(url)
        return
      case 'blank':
        return
      case 'external':
        e.preventDefault()
        if (isBrowserPage(url)) targets.openInBrowser(url)
        else openExternal(url)
        return
      default:
        e.preventDefault()
    }
  })

  // 服务器重定向：登录页去登录窗口；站外页面交给内置浏览器（否则主窗口 / 播放页会跟着重定向离开 YouTube）
  wc.on('will-redirect', (e) => {
    if (!e.isMainFrame) return
    const c = classify(e.url)
    if (c.kind === 'login') {
      e.preventDefault()
      targets.openLogin(c.url)
      return
    }
    if (c.kind === 'external') {
      e.preventDefault()
      if (isBrowserPage(c.url)) targets.openInBrowser(c.url)
      else openExternal(c.url)
    }
  })

  wc.setWindowOpenHandler(({ url: raw }) => {
    const redirected = externalRedirectTarget(raw)
    if (redirected) {
      targets.openInBrowser(redirected)
      return { action: 'deny' }
    }
    const { kind, url } = classify(raw)
    if (kind === 'video') {
      if (isShortsUrl(url)) {
        // Shorts 默认在主窗口打开；播放页里打开的 Shorts 新窗口也回主窗口
        if (role === 'main') void wc.loadURL(url)
        else targets.openInMain(url)
      } else targets.openVideo(url, 'window-open')
    } else if (kind === 'login') targets.openLogin(url)
    else if (kind === 'site') {
      if (role === 'main') {
        // 主窗口：在主窗口内打开（相当于普通点击）
        void wc.loadURL(url)
      } else targets.openInMain(url)
    } else if (kind === 'external') {
      if (isBrowserPage(url)) targets.openInBrowser(url)
      else openExternal(url)
    }
    return { action: 'deny' }
  })
}

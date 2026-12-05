import { BrowserWindow, dialog } from 'electron'
import { translate, type MessageKey } from '../../shared/i18n'
import { classify, isYouTubeHost, YOUTUBE_HOME } from '../../shared/urls'
import { findLoginBrowser } from '../account/browsers'
import { track } from '../analytics'
import { INACTIVE, presentWindow } from '../env'
import { log } from '../log'
import { openExternal } from '../nav-guard'
import { PARTITION } from '../session'
import { settings } from '../settings'
import { getMainWindow, showMainWindow } from './main-window'

let loginWindow: BrowserWindow | null = null

/** 登录页里的帮助、隐私政策等站外链接交给内置浏览器（docs 17.8） */
let openInBrowser: ((url: string) => void) | null = null

export function setLoginBrowserHandler(fn: (url: string) => void) {
  openInBrowser = fn
}

/** 登录被 Google 拒绝后的兜底登录方式（docs 17.9） */
export interface LoginFallback {
  /** 用本机浏览器登录 */
  browserLogin(): void
  /** 打开设置的"账号"分组，手动导入 Cookie */
  openAccountSettings(): void
}

let fallback: LoginFallback | null = null

export function setLoginFallback(next: LoginFallback) {
  fallback = next
}

function isBrowserLink(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** Google 判定为不安全的浏览器时跳到的页面：accounts.google.com/v3/signin/rejected、/signin/rejected */
function isRejectedPage(url: string) {
  try {
    const u = new URL(url)
    return /^accounts\.google\./.test(u.hostname) && /\/signin\/rejected/.test(u.pathname)
  } catch {
    return false
  }
}

/**
 * 登录被拒绝时的兜底（docs 16.1、17.9）：关闭登录窗口，说明原因，提供浏览器登录（本机有 Chromium 内核浏览器时）
 * 和手动导入 Cookie 两种方式；也可以继续在未登录状态下使用。
 */
async function explainRejected(win: BrowserWindow) {
  const parent = getMainWindow()
  const lang = settings().get().language
  const t = (text: MessageKey, params?: Record<string, string>) => translate(lang, text, params)
  win.hide()
  const browser = findLoginBrowser()
  const actions: { label: string; run?: () => void }[] = [
    ...(browser ? [{ label: t('signInWithBrowser', { browser: browser.name }), run: () => fallback?.browserLogin() }] : []),
    { label: t('cookieSignin'), run: () => fallback?.openAccountSettings() },
    { label: t('continueWithoutSignin') },
  ]
  const opts = {
    type: 'info' as const,
    title: t('loginRejectedTitle'),
    message: t('loginRejectedMessage'),
    detail: t(browser ? 'loginRejectedDetail' : 'loginRejectedDetailNoBrowser'),
    buttons: actions.map((a) => a.label),
    defaultId: 0,
    cancelId: actions.length - 1,
  }
  const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts)
  if (!win.isDestroyed()) win.close()
  showMainWindow()
  actions[response]?.run?.()
}

/**
 * Google 登录窗口（docs 6.4 补充）：主窗口、播放页是无边框窗口，登录页没有 YouTube header，
 * 在里面打开会没有返回入口、没有拖拽区域。登录改为独立的普通窗口：系统标题栏、不加载 preload、
 * 与主窗口共用 persist:youtube 分区。登录完成回到 youtube.com 后关闭登录窗口，主窗口重新加载。
 */
export function openLoginWindow(url: string) {
  const c = classify(url)
  if (c.kind !== 'login') return
  if (loginWindow && !loginWindow.isDestroyed()) {
    void loginWindow.loadURL(c.url)
    presentWindow(loginWindow)
    return
  }
  const parent = getMainWindow()
  const win = new BrowserWindow({
    width: 520,
    height: 720,
    minWidth: 400,
    minHeight: 560,
    title: translate(settings().get().language, 'loginTitle'),
    show: false,
    autoHideMenuBar: true,
    ...(parent ? { x: Math.round(parent.getBounds().x + (parent.getBounds().width - 520) / 2), y: parent.getBounds().y + 40 } : {}),
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  })
  loginWindow = win
  const wc = win.webContents
  let finished = false

  const finish = (target: string) => {
    if (finished) return
    finished = true
    const next = classify(target)
    const main = getMainWindow()
    if (main) void main.webContents.loadURL(next.kind === 'site' ? next.url : YOUTUBE_HOME)
    showMainWindow()
    win.close()
    log.info('[login] returned to youtube, login window closed')
  }

  // 回到 youtube.com 且不是 /signin 中转页时，说明登录流程结束（成功或用户取消）
  wc.on('did-navigate', (_e, url) => {
    if (isRejectedPage(url)) {
      log.warn('[login] rejected by Google (embedded browser not allowed)')
      track('sign_in_rejected')
      void explainRejected(win)
      return
    }
    try {
      const u = new URL(url)
      if (isYouTubeHost(u.hostname) && !u.pathname.startsWith('/signin')) finish(url)
    } catch {
      /* ignore */
    }
  })
  // 登录流程（Google 登录 / 确认页、回到 YouTube）留在登录窗口；
  // 帮助、隐私政策等站外页面交给内置浏览器（docs 17.8）
  wc.on('will-navigate', (e) => {
    const c = classify(e.url)
    if (c.kind === 'login' || c.kind === 'site' || c.kind === 'blank') return
    e.preventDefault()
    if (c.kind === 'external' && isBrowserLink(c.url)) openInBrowser?.(c.url)
    else if (c.kind === 'external') openExternal(c.url)
  })
  wc.setWindowOpenHandler(({ url }) => {
    if (isBrowserLink(url)) openInBrowser?.(url)
    else openExternal(url)
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => (INACTIVE ? win.showInactive() : win.show()))
  win.on('closed', () => {
    if (loginWindow === win) loginWindow = null
  })
  void wc.loadURL(c.url)
  log.info('[login] login window opened')
}

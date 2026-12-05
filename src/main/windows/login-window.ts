import { BrowserWindow, dialog } from 'electron'
import { translate, type MessageKey } from '../../shared/i18n'
import { classify, isYouTubeHost, YOUTUBE_HOME } from '../../shared/urls'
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
 * 登录被拒绝时的降级（docs 16.1）：关闭登录窗口，说明原因，客户端在未登录状态下继续使用；
 * 需要账号功能时可以在系统浏览器里打开 YouTube。
 */
async function explainRejected(win: BrowserWindow) {
  const parent = getMainWindow()
  const lang = settings().get().language
  const t = (text: MessageKey) => translate(lang, text)
  win.hide()
  const opts = {
    type: 'info' as const,
    title: t('loginRejectedTitle'),
    message: t('loginRejectedMessage'),
    detail: t('loginRejectedDetail'),
    buttons: [t('continueWithoutSignin'), t('openYouTubeInBrowser')],
    defaultId: 0,
    cancelId: 0,
  }
  const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts)
  if (response === 1) openExternal(YOUTUBE_HOME)
  if (!win.isDestroyed()) win.close()
  showMainWindow()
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

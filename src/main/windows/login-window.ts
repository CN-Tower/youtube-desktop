import { BrowserWindow, dialog } from 'electron'
import { classify, isYouTubeHost, YOUTUBE_HOME } from '../../shared/urls'
import { INACTIVE, presentWindow } from '../env'
import { log } from '../log'
import { openExternal } from '../nav-guard'
import { PARTITION } from '../session'
import { getMainWindow, showMainWindow } from './main-window'

let loginWindow: BrowserWindow | null = null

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
  win.hide()
  const opts = {
    type: 'info' as const,
    title: '无法在应用内登录',
    message: 'Google 拒绝在本应用内登录',
    detail:
      'Google 不允许在内嵌浏览器中登录账号（提示“此浏览器或应用可能不安全”）。\n\n' +
      '你可以继续在未登录状态下浏览和播放视频；订阅、历史记录、会员等需要账号的功能请在浏览器中使用。',
    buttons: ['继续未登录使用', '在浏览器中打开 YouTube'],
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
    title: '登录',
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
  wc.on('will-navigate', (e) => {
    const { protocol } = new URL(e.url)
    if (protocol !== 'https:' && protocol !== 'http:') e.preventDefault()
  })
  wc.setWindowOpenHandler(({ url }) => {
    openExternal(url) // 帮助、隐私政策等链接用系统浏览器打开
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => (INACTIVE ? win.showInactive() : win.show()))
  win.on('closed', () => {
    if (loginWindow === win) loginWindow = null
  })
  void wc.loadURL(c.url)
  log.info('[login] login window opened')
}

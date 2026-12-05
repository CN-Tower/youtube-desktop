import { join } from 'node:path'
import { WebContentsView, type BrowserWindow, type Rectangle } from 'electron'
import { log } from '../log'
import { effectivePlayerTheme, themeBackground } from '../theme'

const LOADING_FILE = join(import.meta.dirname, '../../resources/loading.html')
const TIMEOUT = 15_000

/**
 * 播放页加载图（docs 8.2）：独立 WebContentsView 覆盖在播放页上，不注入播放页 DOM。
 * 打开 / 刷新时显示，播放页 DOM 就绪并渲染首帧后由 PlayerHost 移除。
 */
export class LoadingView {
  private view: WebContentsView | null = null
  private parent: BrowserWindow | null = null
  private attached = false
  private timer: NodeJS.Timeout | null = null

  /** theme：加载页底色（播放页默认跟随播放页主题，内置浏览器使用主界面主题） */
  constructor(private readonly theme: () => 'dark' | 'light' = effectivePlayerTheme) {}

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view
    const view = new WebContentsView({
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    view.setBackgroundColor(themeBackground(this.theme()))
    view.webContents.on('render-process-gone', (_e, d) => {
      log.warn('[player] loading page gone:', d.reason)
    })
    void view.webContents.loadFile(LOADING_FILE).catch((e) => {
      log.warn('[player] loading page failed:', (e as Error).message)
    })
    this.view = view
    return view
  }

  show(win: BrowserWindow, bounds: Rectangle) {
    if (win.isDestroyed()) return
    const view = this.ensureView()
    if (this.attached && this.parent && this.parent !== win) this.hide()
    this.parent = win
    if (!this.attached) {
      try {
        win.contentView.addChildView(view)
        this.attached = true
      } catch (e) {
        log.warn('[player] add loading view failed:', (e as Error).message)
        return
      }
    }
    view.setBounds(bounds)
    view.setBackgroundColor(themeBackground(this.theme()))
    this.restartTimer()
  }

  /** 播放视图重新挂载（单窗口悬浮窗恢复）后由宿主调用，保证加载图仍在上层 */
  raise() {
    if (!this.attached || !this.parent || !this.view || this.parent.isDestroyed()) return
    this.parent.contentView.removeChildView(this.view)
    this.parent.contentView.addChildView(this.view)
  }

  hide() {
    this.clearTimer()
    if (this.attached && this.parent && !this.parent.isDestroyed() && this.view && !this.view.webContents.isDestroyed()) {
      try {
        this.parent.contentView.removeChildView(this.view)
      } catch {
        // 窗口销毁中
      }
    }
    this.attached = false
    this.parent = null
  }

  setBounds(bounds: Rectangle) {
    if (this.attached && this.view && !this.view.webContents.isDestroyed()) this.view.setBounds(bounds)
  }

  setBorderRadius(radius: number) {
    if (this.view && !this.view.webContents.isDestroyed()) this.view.setBorderRadius(radius)
  }

  setTheme() {
    if (this.view && !this.view.webContents.isDestroyed()) {
      this.view.setBackgroundColor(themeBackground(this.theme()))
    }
  }

  destroy() {
    this.hide()
    try {
      if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close()
    } catch {
      // 窗口销毁时子视图可能已经一起销毁
    }
    this.view = null
  }

  private restartTimer() {
    this.clearTimer()
    this.timer = setTimeout(() => {
      log.warn('[player] loading view timeout')
      this.hide()
    }, TIMEOUT)
  }

  private clearTimer() {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
  }
}

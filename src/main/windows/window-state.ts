import { screen, type BrowserWindow, type Rectangle } from 'electron'
import { getStore, type SavedBounds, type StoreShape } from '../store'

type Key = keyof Omit<StoreShape['windowState'], 'playerWasMini'>

const SAVE_DELAY = 500

function visibleOnSomeDisplay(r: Rectangle) {
  const cx = r.x + r.width / 2
  const top = r.y + 10
  return screen.getAllDisplays().some(({ workArea: a }) => {
    return cx >= a.x && cx <= a.x + a.width && top >= a.y && top <= a.y + a.height && r.width <= a.width + 8 && r.height <= a.height + 8
  })
}

function centeredOnPrimary(width: number, height: number): Rectangle {
  const a = screen.getPrimaryDisplay().workArea
  const w = Math.min(width, a.width)
  const h = Math.min(height, a.height)
  return { x: Math.round(a.x + (a.width - w) / 2), y: Math.round(a.y + (a.height - h) / 2), width: w, height: h }
}

/**
 * 窗口位置、尺寸、最大化记忆（docs 11.2）。移动、缩放时防抖 500ms 写入。
 * 恢复时校验位置是否落在某块屏幕的工作区内（拔掉外接显示器后），不在就居中到主屏。
 */
export class WindowStateKeeper {
  private win: BrowserWindow | null = null
  private timer: NodeJS.Timeout | null = null
  private readonly onChange = () => this.scheduleSave()
  private readonly onClose = () => this.saveNow()

  constructor(
    private readonly key: Key,
    private readonly defaults: { width: number; height: number },
    private readonly trackMaximized = true,
  ) {}

  saved(): SavedBounds | undefined {
    return getStore().get(`windowState.${this.key}`) as SavedBounds | undefined
  }

  bounds(): Rectangle {
    const s = this.saved()
    if (s && Number.isFinite(s.x) && Number.isFinite(s.y) && s.width > 0 && s.height > 0 && visibleOnSomeDisplay(s)) {
      return { x: s.x, y: s.y, width: s.width, height: s.height }
    }
    return centeredOnPrimary(this.defaults.width, this.defaults.height)
  }

  isMaximized(): boolean {
    return this.trackMaximized && !!this.saved()?.maximized
  }

  manage(win: BrowserWindow) {
    this.unmanage()
    this.win = win
    for (const evt of ['resize', 'move', 'maximize', 'unmaximize'] as const) win.on(evt as 'resize', this.onChange)
    win.on('close', this.onClose)
  }

  /** 停止跟踪前先保存一次，之后窗口的变化（如进入小窗）不会覆盖已保存的尺寸 */
  unmanage() {
    if (!this.win) return
    this.saveNow()
    const win = this.win
    if (!win.isDestroyed()) {
      for (const evt of ['resize', 'move', 'maximize', 'unmaximize'] as const) win.off(evt as 'resize', this.onChange)
      win.off('close', this.onClose)
    }
    this.win = null
  }

  private scheduleSave() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.saveNow(), SAVE_DELAY)
  }

  saveNow() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const win = this.win
    if (!win || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return
    const maximized = win.isMaximized()
    const b = maximized ? win.getNormalBounds() : win.getBounds()
    const value: SavedBounds = { ...b, ...(this.trackMaximized ? { maximized } : {}) }
    getStore().set(`windowState.${this.key}`, value)
  }
}

export const MINI = { longSide: 480, margin: 24, shortMin: 162, longMin: 288 }

/** 小窗最小尺寸：横屏 288×162，竖屏（Shorts）162×288 */
export function miniMinSize(ratio: number): [number, number] {
  return ratio >= 1 ? [MINI.longMin, MINI.shortMin] : [MINI.shortMin, MINI.longMin]
}

/** 按视频比例计算小窗尺寸。长边沿用上次小窗的长边，首次为 480px（docs 8.6） */
export function miniSize(ratio: number, longSide: number = MINI.longSide) {
  return ratio >= 1
    ? { width: Math.round(longSide), height: Math.round(longSide / ratio) }
    : { width: Math.round(longSide * ratio), height: Math.round(longSide) }
}

export class MiniStateKeeper extends WindowStateKeeper {
  constructor() {
    super('mini', { width: 480, height: 270 }, false)
  }

  /** 上次的小窗位置；首次为当前屏幕工作区右下角，边距 24px */
  boundsFor(ratio: number, win: BrowserWindow): Rectangle {
    const s = this.saved()
    const longSide = s ? Math.max(s.width, s.height) : MINI.longSide
    const size = miniSize(ratio, Math.max(MINI.longMin, Math.min(longSide, 1200)))
    if (s && visibleOnSomeDisplay({ ...s, ...size })) {
      // 横竖切换后尺寸变了，可能超出屏幕：保持在所在屏幕的工作区内
      const a = screen.getDisplayMatching({ ...s, ...size }).workArea
      const x = Math.min(Math.max(s.x, a.x), a.x + a.width - size.width)
      const y = Math.min(Math.max(s.y, a.y), a.y + a.height - size.height)
      return { x, y, ...size }
    }
    const a = screen.getDisplayMatching(win.getBounds()).workArea
    return {
      x: a.x + a.width - size.width - MINI.margin,
      y: a.y + a.height - size.height - MINI.margin,
      ...size,
    }
  }
}

export const MAIN_WINDOW = { defaultWidth: 1280, defaultHeight: 800, minWidth: 1000, minHeight: 640 }
export const PLAYER_WINDOW = { defaultWidth: 1086, defaultHeight: 660, minWidth: 640, minHeight: 400 }
/** 内置浏览器窗口（多窗口模式），内容区比主窗口更宽裕 */
export const BROWSER_WINDOW = { defaultWidth: 1100, defaultHeight: 720, minWidth: 720, minHeight: 480 }

export const mainWindowState = new WindowStateKeeper('main', { width: MAIN_WINDOW.defaultWidth, height: MAIN_WINDOW.defaultHeight })
export const playerWindowState = new WindowStateKeeper('player', { width: PLAYER_WINDOW.defaultWidth, height: PLAYER_WINDOW.defaultHeight })
export const browserWindowState = new WindowStateKeeper('browser', { width: BROWSER_WINDOW.defaultWidth, height: BROWSER_WINDOW.defaultHeight })
export const miniWindowState = new MiniStateKeeper()

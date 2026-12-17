import { ipcMain, webContents, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import {
  INVOKE_ROLES,
  SEND_ROLES,
  type InvokeChannel,
  type InvokeChannels,
  type NavState,
  type PushChannel,
  type PushChannels,
  type Role,
  type SendChannel,
  type SendChannels,
} from '../shared/ipc'
import { isYouTubePageUrl } from '../shared/urls'
import { log } from './log'

export interface Caller {
  wc: WebContents
  role: Role
  /** 调用方所在的原生窗口。单窗口模式的播放视图登记为主窗口（docs 10 末尾）。 */
  host: BrowserWindow | null
  /** 调用方是已登记的本地页面时为它的 file:// 地址（不含查询参数），YouTube 页面为空 */
  localPage?: string
}

interface Entry {
  role: Role
  host: () => BrowserWindow | null
}

const registry = new Map<number, Entry>()

/**
 * 本地页面的 file:// 地址和允许在上面调用 IPC 的角色（download 10.5）：网络错误提示页、管理页只能以主页面身份调用，
 * 壳页只能以浏览器身份调用，本地播放页只能以播放页身份调用
 */
const localPages = new Map<string, readonly Role[]>()
export function allowLocalPage(fileUrl: string, roles: readonly Role[]) {
  localPages.set(fileUrl, roles)
}
/** 地址是已登记的本地页面时返回它的登记地址（去掉查询参数和 hash） */
function localPageOf(url: string): string | undefined {
  try {
    const u = new URL(url)
    if (u.protocol !== 'file:') return undefined
    const key = `${u.origin === 'null' ? 'file://' : u.origin}${u.pathname}`
    return localPages.has(key) ? key : undefined
  } catch {
    return undefined
  }
}

/** webContents 创建时登记角色和宿主窗口（docs 6.3） */
export function registerContents(wc: WebContents, role: Role, host: () => BrowserWindow | null) {
  const id = wc.id
  registry.set(id, { role, host })
  wc.once('destroyed', () => registry.delete(id))
}

export function roleOf(wc: WebContents): Role | undefined {
  return registry.get(wc.id)?.role
}

function check(channel: string, allowed: readonly Role[], event: IpcMainEvent | IpcMainInvokeEvent): Caller | null {
  const wc = event.sender
  const entry = registry.get(wc.id)
  const frame = event.senderFrame
  const deny = (why: string) => {
    log.warn(`[ipc] rejected ${channel} from wc#${wc.id}: ${why}`)
    return null
  }
  if (!entry) return deny('unregistered sender')
  if (!allowed.includes(entry.role)) return deny(`role ${entry.role} not allowed`)
  if (!frame || frame.parent) return deny('not top-level frame')
  const localPage = localPageOf(frame.url)
  const urlOk = isYouTubePageUrl(frame.url) || (!!localPage && !!localPages.get(localPage)?.includes(entry.role))
  if (!urlOk) return deny(`sender url not allowed (${safeOrigin(frame.url)})`)
  return { wc, role: entry.role, host: entry.host(), localPage }
}

function safeOrigin(url: string) {
  try {
    return new URL(url).origin
  } catch {
    return 'invalid'
  }
}

export function onSend<C extends SendChannel>(channel: C, handler: (payload: SendChannels[C], caller: Caller) => void) {
  ipcMain.on(channel, (event, payload) => {
    const caller = check(channel, SEND_ROLES[channel], event)
    if (!caller) return
    try {
      handler(payload as SendChannels[C], caller)
    } catch (e) {
      log.error(`[ipc] ${channel} handler failed`, e)
    }
  })
}

export function onInvoke<C extends InvokeChannel>(
  channel: C,
  handler: (args: InvokeChannels[C]['args'], caller: Caller) => InvokeChannels[C]['result'] | Promise<InvokeChannels[C]['result']>,
) {
  ipcMain.handle(channel, async (event, args) => {
    const caller = check(channel, INVOKE_ROLES[channel], event)
    if (!caller) throw new Error('forbidden')
    return handler(args as InvokeChannels[C]['args'], caller)
  })
}

export function push<C extends PushChannel>(wc: WebContents | null | undefined, channel: C, payload: PushChannels[C]) {
  if (!wc || wc.isDestroyed()) return
  wc.send(channel, payload)
}

/** 页面加载 / 导航状态：主窗口和播放页共用（docs 7.5、8.3） */
export function pushNavState(wc: WebContents) {
  const state: NavState = {
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
  }
  push(wc, 'nav:state', state)
}

/** 宿主窗口为 win 的所有页面（单窗口模式下主窗口同时承载主页面和播放视图） */
export function contentsHostedBy(win: BrowserWindow): WebContents[] {
  const out: WebContents[] = []
  for (const [id, entry] of registry) {
    if (entry.host() !== win) continue
    const wc = webContents.fromId(id)
    if (wc && !wc.isDestroyed()) out.push(wc)
  }
  return out
}

/** window:state：变化时推送给该窗口承载的页面，页面加载完成后推送一次（docs 10） */
export function pushWindowState(win: BrowserWindow) {
  if (win.isDestroyed()) return
  const state = { maximized: win.isMaximized(), fullscreen: win.isFullScreen(), focused: win.isFocused() }
  for (const wc of contentsHostedBy(win)) push(wc, 'window:state', state)
}

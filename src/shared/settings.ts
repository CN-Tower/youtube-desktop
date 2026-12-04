export type WindowMode = 'multi' | 'single'
export type CloseMainWindow = 'quit' | 'tray'
export type ProxyMode = 'system' | 'direct' | 'custom'
/** 播放页主题：跟随主窗口（默认）、固定浅色 / 深色 */
export type PlayerTheme = 'follow' | 'light' | 'dark'

export interface ProxySettings {
  mode: ProxyMode
  url: string
}

export interface Settings {
  version: 1
  windowMode: WindowMode
  /** 仅 Windows 使用 */
  closeMainWindow: CloseMainWindow
  /** 播放页可以单独设置主题，默认跟随主窗口 */
  playerTheme: PlayerTheme
  proxy: ProxySettings
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  windowMode: 'multi',
  closeMainWindow: 'quit',
  playerTheme: 'follow',
  proxy: { mode: 'system', url: '' },
}

/** 设置 modal 可以通过 settings:set 修改的字段。windowMode 只能走 window-mode:set（docs 10）。 */
export type SettingsPatch = Partial<Pick<Settings, 'closeMainWindow' | 'playerTheme' | 'proxy'>>

const PROXY_RE = /^(https?|socks5?):\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/

/** 校验自定义代理地址：http://host:port、https://host:port、socks5://host:port */
export function isValidProxyUrl(url: string): boolean {
  const m = PROXY_RE.exec(url.trim())
  if (!m) return false
  const port = Number(m[3])
  return port > 0 && port < 65536
}

export type PatchResult = { ok: true; settings: Settings } | { ok: false; error: string }

/**
 * 按白名单合并 patch，未知字段丢弃，非法取值返回错误（docs 10 settings:set）。
 * 主进程使用；preload 也可以用来提前提示。
 */
export function applySettingsPatch(current: Settings, patch: unknown): PatchResult {
  if (!patch || typeof patch !== 'object') return { ok: false, error: '参数格式不正确' }
  const p = patch as Record<string, unknown>
  const next: Settings = { ...current, proxy: { ...current.proxy } }

  if ('closeMainWindow' in p) {
    if (p.closeMainWindow !== 'quit' && p.closeMainWindow !== 'tray') return { ok: false, error: '关闭主窗口选项不正确' }
    next.closeMainWindow = p.closeMainWindow
  }
  if ('playerTheme' in p) {
    if (p.playerTheme !== 'follow' && p.playerTheme !== 'light' && p.playerTheme !== 'dark') {
      return { ok: false, error: '播放页主题选项不正确' }
    }
    next.playerTheme = p.playerTheme
  }
  if ('proxy' in p) {
    const proxy = p.proxy as Record<string, unknown> | null
    if (!proxy || typeof proxy !== 'object') return { ok: false, error: '代理设置格式不正确' }
    const mode = proxy.mode ?? next.proxy.mode
    if (mode !== 'system' && mode !== 'direct' && mode !== 'custom') return { ok: false, error: '代理模式不正确' }
    const url = typeof proxy.url === 'string' ? proxy.url.trim() : next.proxy.url
    if (mode === 'custom' && !isValidProxyUrl(url)) {
      return { ok: false, error: '代理地址格式不正确，示例：http://127.0.0.1:7890 或 socks5://127.0.0.1:7890' }
    }
    next.proxy = { mode, url }
  }
  return { ok: true, settings: next }
}

/** 读取持久化数据时使用：任何字段非法都回退到默认值（docs 11.1） */
export function normalizeSettings(raw: unknown): { settings: Settings; fixed: string[] } {
  const fixed: string[] = []
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const s: Settings = { ...DEFAULT_SETTINGS, proxy: { ...DEFAULT_SETTINGS.proxy } }
  if (r.windowMode === 'multi' || r.windowMode === 'single') s.windowMode = r.windowMode
  else if (r.windowMode !== undefined) fixed.push('windowMode')
  if (r.closeMainWindow === 'quit' || r.closeMainWindow === 'tray') s.closeMainWindow = r.closeMainWindow
  else if (r.closeMainWindow !== undefined) fixed.push('closeMainWindow')
  if (r.playerTheme === 'follow' || r.playerTheme === 'light' || r.playerTheme === 'dark') s.playerTheme = r.playerTheme
  else if (r.playerTheme !== undefined) fixed.push('playerTheme')
  const proxy = r.proxy as Record<string, unknown> | undefined
  if (proxy && typeof proxy === 'object') {
    const mode = proxy.mode
    const url = typeof proxy.url === 'string' ? proxy.url : ''
    if ((mode === 'system' || mode === 'direct') || (mode === 'custom' && isValidProxyUrl(url))) {
      s.proxy = { mode, url }
    } else fixed.push('proxy')
  } else if (proxy !== undefined) fixed.push('proxy')
  return { settings: s, fixed }
}

import { bossKeyProblem, DEFAULT_BOSS_KEY, normalizeAccelerator } from './accelerator'
import { DEFAULT_QUALITY, isDownloadQuality, type DownloadQuality } from './download'
import type { GamepadConfirm } from './gamepad'
import { DEFAULT_LANGUAGE, isLanguage, type Language, type MessageKey } from './i18n'

export type WindowMode = 'multi' | 'single'
export type CloseMainWindow = 'quit' | 'tray'
export type ProxyMode = 'system' | 'direct' | 'custom'
/** 主界面主题（客户端按钮、设置弹窗、窗口底色）：跟随系统 / 浅色 / 深色 */
export type MainTheme = 'system' | 'light' | 'dark'
/** 播放页主题：跟随主窗口（默认）、固定浅色 / 深色 */
export type PlayerTheme = 'follow' | 'light' | 'dark'

/** 窗口缩放档位（百分比），100 为默认 */
export const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 175, 200] as const
export type ZoomPercent = (typeof ZOOM_STEPS)[number]

export function isZoomPercent(v: unknown): v is ZoomPercent {
  return typeof v === 'number' && (ZOOM_STEPS as readonly number[]).includes(v)
}

export interface ProxySettings {
  mode: ProxyMode
  url: string
}

/** 老板键（specs/2026-12-15-boss-key.md）：全局快捷键隐藏 / 显示所有窗口 */
export interface BossKeySettings {
  enabled: boolean
  /** Electron accelerator 规范写法（src/shared/accelerator.ts），如 Control+Shift+V */
  accelerator: string
}

export type { GamepadConfirm }

/** 手柄操作（specs/2026-12-17-gamepad.md 第 12 节） */
export interface GamepadSettings {
  enabled: boolean
  /** 确认键：south 为下方键（Xbox A、PlayStation ✕），east 为右方键（Switch A）；返回键随之对调 */
  confirm: GamepadConfirm
}

export function isGamepadConfirm(v: unknown): v is GamepadConfirm {
  return v === 'south' || v === 'east'
}

/** 同时下载的任务数 */
export type DownloadConcurrency = 1 | 2 | 3

/** 视频下载（specs/2026-12-17-download-videos.md 第 13 节） */
export interface DownloadSettings {
  /** 保存目录，空字符串表示默认目录：系统下载目录下的 youtube-desktop（如 ~/Downloads/youtube-desktop）。只能通过 download:choose-dir 修改 */
  dir: string
  /** 默认画质，开始下载时选了别的画质会写回这里 */
  quality: DownloadQuality
  concurrency: DownloadConcurrency
  /** 下载时使用客户端的登录信息（download 7.6），默认关闭 */
  useAccount: boolean
  /** 下载完成、失败时发系统通知 */
  notify: boolean
}

export interface Settings {
  /** 2：macOS 的 closeMainWindow 默认迁移为隐藏到托盘 */
  version: 2
  windowMode: WindowMode
  /** 关闭主窗口时：隐藏到托盘 / 退出客户端 */
  closeMainWindow: CloseMainWindow
  /** 主界面主题，默认跟随系统 */
  mainTheme: MainTheme
  /** 播放页可以单独设置主题，默认跟随主窗口 */
  playerTheme: PlayerTheme
  /** 窗口缩放（百分比），默认 100 */
  zoom: ZoomPercent
  /** 登录系统后自动启动 */
  launchAtLogin: boolean
  /** 禁用 GPU 硬件加速，重启客户端后生效 */
  disableGpu: boolean
  /** 开发模式：重启客户端后可以打开开发者工具 */
  devMode: boolean
  /** 客户端语言（重启后生效） */
  language: Language
  /** 屏蔽广告（specs/2026-12-15-ad-block.md），默认打开；切换后重新加载页面 */
  adBlock: boolean
  /** 老板键，默认打开，组合键默认 Control+Shift+V */
  bossKey: BossKeySettings
  /** 手柄操作，默认打开：只在客户端是前台窗口时响应（gamepad 12.1） */
  gamepad: GamepadSettings
  proxy: ProxySettings
  download: DownloadSettings
}

export const DEFAULT_SETTINGS: Settings = {
  version: 2,
  windowMode: 'single',
  closeMainWindow: 'tray',
  mainTheme: 'system',
  playerTheme: 'follow',
  zoom: 100,
  launchAtLogin: false,
  disableGpu: false,
  devMode: false,
  language: DEFAULT_LANGUAGE,
  adBlock: true,
  bossKey: { enabled: true, accelerator: DEFAULT_BOSS_KEY },
  gamepad: { enabled: true, confirm: 'south' },
  proxy: { mode: 'system', url: '' },
  download: { dir: '', quality: DEFAULT_QUALITY, concurrency: 2, useAccount: false, notify: true },
}

/**
 * 设置 modal 可以通过 settings:set 修改的字段。windowMode 只能走 window-mode:set（docs 10）。
 * bossKey、gamepad 可以只改其中一项。download 不含 dir：保存位置只能来自主进程的原生对话框（download 13）
 */
export type SettingsPatch = Partial<
  Pick<Settings, 'closeMainWindow' | 'mainTheme' | 'playerTheme' | 'zoom' | 'launchAtLogin' | 'disableGpu' | 'devMode' | 'language' | 'adBlock' | 'proxy'>
> & { bossKey?: Partial<BossKeySettings>; gamepad?: Partial<GamepadSettings>; download?: Partial<Omit<DownloadSettings, 'dir'>> }

export function isDownloadConcurrency(v: unknown): v is DownloadConcurrency {
  return v === 1 || v === 2 || v === 3
}

/** 保存目录必须是绝对路径（macOS / Linux 以 / 开头，Windows 为盘符或 UNC 路径）；空字符串为系统下载目录 */
export function isAbsoluteDir(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 1024 || /[\0\r\n]/.test(v)) return false
  return v.startsWith('/') || /^[A-Za-z]:[\\/]/.test(v) || /^\\\\[^\\]+\\[^\\]+/.test(v)
}

const PROXY_RE = /^(https?|socks5?):\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/

/** 校验自定义代理地址：http://host:port、https://host:port、socks5://host:port */
export function isValidProxyUrl(url: string): boolean {
  const m = PROXY_RE.exec(url.trim())
  if (!m) return false
  const port = Number(m[3])
  return port > 0 && port < 65536
}

/** error 是词表 key，由显示的地方按当前语言翻译 */
export type PatchResult = { ok: true; settings: Settings } | { ok: false; error: MessageKey }

/**
 * 按白名单合并 patch，未知字段丢弃，非法取值返回错误（docs 10 settings:set）。
 * 主进程使用；preload 也可以用来提前提示。
 */
export function applySettingsPatch(current: Settings, patch: unknown): PatchResult {
  if (!patch || typeof patch !== 'object') return { ok: false, error: 'settingsErrorFormat' }
  const p = patch as Record<string, unknown>
  const next: Settings = {
    ...current,
    proxy: { ...current.proxy },
    bossKey: { ...current.bossKey },
    gamepad: { ...current.gamepad },
    download: { ...current.download },
  }

  if ('closeMainWindow' in p) {
    if (p.closeMainWindow !== 'quit' && p.closeMainWindow !== 'tray') return { ok: false, error: 'settingsErrorCloseMainWindow' }
    next.closeMainWindow = p.closeMainWindow
  }
  if ('mainTheme' in p) {
    if (p.mainTheme !== 'system' && p.mainTheme !== 'light' && p.mainTheme !== 'dark') {
      return { ok: false, error: 'settingsErrorMainTheme' }
    }
    next.mainTheme = p.mainTheme
  }
  if ('playerTheme' in p) {
    if (p.playerTheme !== 'follow' && p.playerTheme !== 'light' && p.playerTheme !== 'dark') {
      return { ok: false, error: 'settingsErrorPlayerTheme' }
    }
    next.playerTheme = p.playerTheme
  }
  if ('zoom' in p) {
    if (!isZoomPercent(p.zoom)) return { ok: false, error: 'settingsErrorZoom' }
    next.zoom = p.zoom
  }
  if ('launchAtLogin' in p) {
    if (typeof p.launchAtLogin !== 'boolean') return { ok: false, error: 'settingsErrorLaunchAtLogin' }
    next.launchAtLogin = p.launchAtLogin
  }
  if ('disableGpu' in p) {
    if (typeof p.disableGpu !== 'boolean') return { ok: false, error: 'settingsErrorDisableGpu' }
    next.disableGpu = p.disableGpu
  }
  if ('devMode' in p) {
    if (typeof p.devMode !== 'boolean') return { ok: false, error: 'settingsErrorDevMode' }
    next.devMode = p.devMode
  }
  if ('language' in p) {
    if (!isLanguage(p.language)) return { ok: false, error: 'settingsErrorLanguage' }
    next.language = p.language
  }
  if ('adBlock' in p) {
    if (typeof p.adBlock !== 'boolean') return { ok: false, error: 'settingsErrorAdBlock' }
    next.adBlock = p.adBlock
  }
  if ('bossKey' in p) {
    const bk = p.bossKey as Record<string, unknown> | null
    if (!bk || typeof bk !== 'object') return { ok: false, error: 'settingsErrorBossKey' }
    const enabled = bk.enabled ?? next.bossKey.enabled
    if (typeof enabled !== 'boolean') return { ok: false, error: 'settingsErrorBossKey' }
    const accelerator = 'accelerator' in bk ? normalizeAccelerator(bk.accelerator) : next.bossKey.accelerator
    if (!accelerator) return { ok: false, error: 'settingsErrorBossKey' }
    // 能不能用（要有 Ctrl / Alt / ⌘、不和常用快捷键重复）返回具体原因，设置界面直接显示
    const problem = bossKeyProblem(accelerator)
    if (problem) return { ok: false, error: problem }
    next.bossKey = { enabled, accelerator }
  }
  if ('gamepad' in p) {
    const g = p.gamepad as Record<string, unknown> | null
    if (!g || typeof g !== 'object') return { ok: false, error: 'settingsErrorGamepad' }
    if ('enabled' in g) {
      if (typeof g.enabled !== 'boolean') return { ok: false, error: 'settingsErrorGamepad' }
      next.gamepad.enabled = g.enabled
    }
    if ('confirm' in g) {
      if (!isGamepadConfirm(g.confirm)) return { ok: false, error: 'settingsErrorGamepad' }
      next.gamepad.confirm = g.confirm
    }
  }
  if ('proxy' in p) {
    const proxy = p.proxy as Record<string, unknown> | null
    if (!proxy || typeof proxy !== 'object') return { ok: false, error: 'settingsErrorProxyFormat' }
    const mode = proxy.mode ?? next.proxy.mode
    if (mode !== 'system' && mode !== 'direct' && mode !== 'custom') return { ok: false, error: 'settingsErrorProxyMode' }
    const url = typeof proxy.url === 'string' ? proxy.url.trim() : next.proxy.url
    if (mode === 'custom' && !isValidProxyUrl(url)) {
      return { ok: false, error: 'invalidProxy' }
    }
    next.proxy = { mode, url }
  }
  if ('download' in p) {
    const d = p.download as Record<string, unknown> | null
    if (!d || typeof d !== 'object') return { ok: false, error: 'settingsErrorDownload' }
    // 保存位置只能走 download:choose-dir（主进程弹原生对话框），页面不能指定任意路径
    if ('dir' in d) return { ok: false, error: 'settingsErrorDownload' }
    if ('quality' in d) {
      if (!isDownloadQuality(d.quality)) return { ok: false, error: 'settingsErrorDownload' }
      next.download.quality = d.quality
    }
    if ('concurrency' in d) {
      if (!isDownloadConcurrency(d.concurrency)) return { ok: false, error: 'settingsErrorDownload' }
      next.download.concurrency = d.concurrency
    }
    if ('useAccount' in d) {
      if (typeof d.useAccount !== 'boolean') return { ok: false, error: 'settingsErrorDownload' }
      next.download.useAccount = d.useAccount
    }
    if ('notify' in d) {
      if (typeof d.notify !== 'boolean') return { ok: false, error: 'settingsErrorDownload' }
      next.download.notify = d.notify
    }
  }
  return { ok: true, settings: next }
}

/** 读取持久化数据时使用：任何字段非法都回退到默认值（docs 11.1） */
export function normalizeSettings(raw: unknown): { settings: Settings; fixed: string[] } {
  const fixed: string[] = []
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const s: Settings = {
    ...DEFAULT_SETTINGS,
    proxy: { ...DEFAULT_SETTINGS.proxy },
    bossKey: { ...DEFAULT_SETTINGS.bossKey },
    gamepad: { ...DEFAULT_SETTINGS.gamepad },
    download: { ...DEFAULT_SETTINGS.download },
  }
  if (r.windowMode === 'multi' || r.windowMode === 'single') s.windowMode = r.windowMode
  else if (r.windowMode !== undefined) fixed.push('windowMode')
  if (r.closeMainWindow === 'quit' || r.closeMainWindow === 'tray') s.closeMainWindow = r.closeMainWindow
  else if (r.closeMainWindow !== undefined) fixed.push('closeMainWindow')
  if (r.mainTheme === 'system' || r.mainTheme === 'light' || r.mainTheme === 'dark') s.mainTheme = r.mainTheme
  else if (r.mainTheme !== undefined) fixed.push('mainTheme')
  if (r.playerTheme === 'follow' || r.playerTheme === 'light' || r.playerTheme === 'dark') s.playerTheme = r.playerTheme
  else if (r.playerTheme !== undefined) fixed.push('playerTheme')
  if (isZoomPercent(r.zoom)) s.zoom = r.zoom
  else if (r.zoom !== undefined) fixed.push('zoom')
  if (typeof r.launchAtLogin === 'boolean') s.launchAtLogin = r.launchAtLogin
  else if (r.launchAtLogin !== undefined) fixed.push('launchAtLogin')
  if (typeof r.disableGpu === 'boolean') s.disableGpu = r.disableGpu
  else if (r.disableGpu !== undefined) fixed.push('disableGpu')
  if (typeof r.devMode === 'boolean') s.devMode = r.devMode
  else if (r.devMode !== undefined) fixed.push('devMode')
  if (isLanguage(r.language)) s.language = r.language
  else if (r.language !== undefined) fixed.push('language')
  // 旧配置里没有这个字段，读出来就是默认的打开，不需要迁移
  if (typeof r.adBlock === 'boolean') s.adBlock = r.adBlock
  else if (r.adBlock !== undefined) fixed.push('adBlock')
  // 旧配置里没有老板键：读出来是默认的打开、Control+Shift+V，不需要迁移。两项分别校验，一项坏了不影响另一项
  const bossKey = r.bossKey as Record<string, unknown> | undefined
  if (bossKey && typeof bossKey === 'object') {
    const accelerator = normalizeAccelerator(bossKey.accelerator)
    const enabledOk = typeof bossKey.enabled === 'boolean'
    const acceleratorOk = !!accelerator && !bossKeyProblem(accelerator)
    if (enabledOk) s.bossKey.enabled = bossKey.enabled as boolean
    if (acceleratorOk) s.bossKey.accelerator = accelerator
    if (!enabledOk || !acceleratorOk) fixed.push('bossKey')
  } else if (bossKey !== undefined) fixed.push('bossKey')
  // 旧配置里没有手柄设置：读出来是默认的打开、下方键确认，不需要迁移（gamepad 12.1）。两项分别校验
  const gamepad = r.gamepad as Record<string, unknown> | undefined
  if (gamepad && typeof gamepad === 'object') {
    let bad = false
    if (typeof gamepad.enabled === 'boolean') s.gamepad.enabled = gamepad.enabled
    else if (gamepad.enabled !== undefined) bad = true
    if (isGamepadConfirm(gamepad.confirm)) s.gamepad.confirm = gamepad.confirm
    else if (gamepad.confirm !== undefined) bad = true
    if (bad) fixed.push('gamepad')
  } else if (gamepad !== undefined) fixed.push('gamepad')
  const proxy = r.proxy as Record<string, unknown> | undefined
  if (proxy && typeof proxy === 'object') {
    const mode = proxy.mode
    const url = typeof proxy.url === 'string' ? proxy.url : ''
    if ((mode === 'system' || mode === 'direct') || (mode === 'custom' && isValidProxyUrl(url))) {
      s.proxy = { mode, url }
    } else fixed.push('proxy')
  } else if (proxy !== undefined) fixed.push('proxy')
  // 旧配置里没有下载设置：读出来是默认值，不需要迁移（download 13）。各项分别校验，一项坏了不影响其它项
  const download = r.download as Record<string, unknown> | undefined
  if (download && typeof download === 'object') {
    let bad = false
    if (download.dir === '' || isAbsoluteDir(download.dir)) s.download.dir = download.dir as string
    else if (download.dir !== undefined) bad = true
    if (isDownloadQuality(download.quality)) s.download.quality = download.quality
    else if (download.quality !== undefined) bad = true
    if (isDownloadConcurrency(download.concurrency)) s.download.concurrency = download.concurrency
    else if (download.concurrency !== undefined) bad = true
    if (typeof download.useAccount === 'boolean') s.download.useAccount = download.useAccount
    else if (download.useAccount !== undefined) bad = true
    if (typeof download.notify === 'boolean') s.download.notify = download.notify
    else if (download.notify !== undefined) bad = true
    if (bad) fixed.push('download')
  } else if (download !== undefined) fixed.push('download')
  return { settings: s, fixed }
}

import { bossKeyProblem, DEFAULT_BOSS_KEY, normalizeAccelerator } from './accelerator'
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

/** 老板键（specs/boss-key.md）：全局快捷键隐藏 / 显示所有窗口 */
export interface BossKeySettings {
  enabled: boolean
  /** Electron accelerator 规范写法（src/shared/accelerator.ts），如 Control+Shift+V */
  accelerator: string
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
  /** 屏蔽广告（specs/ad-block.md），默认打开；切换后重新加载页面 */
  adBlock: boolean
  /** 老板键，默认打开，组合键默认 Control+Shift+V */
  bossKey: BossKeySettings
  proxy: ProxySettings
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
  proxy: { mode: 'system', url: '' },
}

/**
 * 设置 modal 可以通过 settings:set 修改的字段。windowMode 只能走 window-mode:set（docs 10）。
 * bossKey 可以只改其中一项（开关或组合键）
 */
export type SettingsPatch = Partial<
  Pick<Settings, 'closeMainWindow' | 'mainTheme' | 'playerTheme' | 'zoom' | 'launchAtLogin' | 'disableGpu' | 'devMode' | 'language' | 'adBlock' | 'proxy'>
> & { bossKey?: Partial<BossKeySettings> }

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
  const next: Settings = { ...current, proxy: { ...current.proxy }, bossKey: { ...current.bossKey } }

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
  return { ok: true, settings: next }
}

/** 读取持久化数据时使用：任何字段非法都回退到默认值（docs 11.1） */
export function normalizeSettings(raw: unknown): { settings: Settings; fixed: string[] } {
  const fixed: string[] = []
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const s: Settings = { ...DEFAULT_SETTINGS, proxy: { ...DEFAULT_SETTINGS.proxy }, bossKey: { ...DEFAULT_SETTINGS.bossKey } }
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

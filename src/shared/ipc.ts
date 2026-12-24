/**
 * IPC 通道集中声明（docs 4.4、6.3、第 10 节）。
 * 主进程和 preload 都从这里引用通道名和载荷类型；每个页面 → 主进程的通道声明允许的调用方角色，
 * 主进程在 IpcRouter 统一校验。
 */
import type { AccountState, AccountTask } from './account'
import type { CaptureResult } from './accelerator'
import type { ComponentName, ComponentsState } from './components'
import type {
  DownloadControlAction,
  DownloadQuality,
  DownloadsPageEntry,
  DownloadStartResult,
  DownloadStorage,
  DownloadTask,
  LocalAction,
  LocalOpenResult,
  ProbeResult,
} from './download'
import type { GamepadDevPad, GamepadInput, GamepadState } from './gamepad'
import type { MessageKey } from './i18n'
import type { Settings, SettingsPatch, WindowMode } from './settings'

export type Role = 'main' | 'player' | 'browser'
export type Platform = 'darwin' | 'win32' | 'linux'
/** 设置 modal 的分组 */
export type SettingsTab = 'general' | 'account' | 'developer' | 'window' | 'network' | 'download' | 'shortcuts' | 'about'

/** 设置"开发"分组里可以打开的目录 */
export type AppFolder = 'userData' | 'logs'

export interface WindowState {
  maximized: boolean
  fullscreen: boolean
  focused: boolean
}

export interface NavState {
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
}

export interface PlayerPageState {
  /** 单窗口模式：播放页嵌在主窗口里（显示"关闭当前页"） */
  embedded: boolean
  pinned: boolean
  mini: boolean
  /** 单窗口模式：主界面右下角悬浮窗 */
  float: boolean
  /** 正在切到小窗 / 悬浮窗（窗口或视图还在缩放）；悬浮窗据此在切换期间让视频铺满，避免中途露出底色 */
  shrinking: boolean
  /** 窗口模式切换后恢复播放：原来是暂停的，开始播放时立即暂停 */
  startPaused: boolean
  /** 单窗口模式：播放页被内置浏览器页盖住，暂停播放；露出来后继续（docs 9.3） */
  covered: boolean
  /** 老板键隐藏了窗口：暂停播放，显示后继续（boss-key 3.3） */
  hidden: boolean
}

export interface HoverState {
  inWindow: boolean
  inBar: boolean
}

/** 内置浏览器 header 的状态（docs 17.8） */
export interface BrowserState {
  /** 单窗口模式：浏览器页嵌在主窗口里，显示"关闭当前页" */
  embedded: boolean
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  title: string
  url: string
}

/** 主界面右下角悬浮按钮的状态 */
export interface PlayerMainState {
  /** 播放页已打开：主界面显示"打开播放页"按钮 */
  opened: boolean
}

/** 主界面右下角"打开浏览器"按钮的状态 */
export interface BrowserMainState {
  /** 内置浏览器打开着：主界面显示"打开浏览器"按钮 */
  opened: boolean
}

export type UpdateState = 'idle' | 'disabled' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'

export interface UpdateStatus {
  state: UpdateState
  message?: string
  version?: string
}

/** 增量更新（docs/updater-patch.md）：增量包已下载、下次启动生效时 ready 为 true */
export interface PatchStatus {
  ready: boolean
  version?: string
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  platform: Platform
  /** 播放页当前是否打开（切换窗口模式前确认用） */
  playerOpened: boolean
  /** 本次启动实际应用的禁用 GPU 加速值；和设置里的当前值不同时需要重启 */
  disableGpuApplied: boolean
  /** 本次启动实际应用的开发模式；和设置里的当前值不同时需要重启 */
  devModeApplied: boolean
  /** 增量更新的设备 ID（docs/updater-patch.md"设备 ID 与分桶"），填 update.json 的 wl / bl 用 */
  deviceId: string
  /** 老板键的组合键当前已注册；设置打开了但注册失败（被其它应用占用）时为 false（boss-key 9.4） */
  bossKeyActive: boolean
}

/**
 * 录制老板键组合键时主进程推给设置 modal 的结果（boss-key 9.3）。
 * pending、invalid 时继续录制；done、cancel 时录制已经结束
 */
export type BossKeyCapture = CaptureResult | { state: 'cancel' }

export type ModeSwitchResult = { ok: true } | { ok: false; reason: 'busy' | 'invalid' | 'error' }

/** error 是词表 key（见 src/shared/i18n） */
export type SettingsSetResult = { ok: true; settings: Settings } | { ok: false; error: MessageKey }

export type FloatDragPhase = 'start' | 'move' | 'end'

/** 快捷键调整缩放后的提示：达到上下限时不再变化，只显示提示 */
export interface ZoomTip {
  scale: number
  limit?: 'min' | 'max'
}

export type LogLevel = 'info' | 'warn' | 'error'

/** 页面 → 主进程，单向（ipcRenderer.send） */
export interface SendChannels {
  'window:minimize': void
  'window:toggle-maximize': void
  'window:close': void
  'window:titlebar-dblclick': void
  /** B / Ctrl+Tab / 手柄选择键：按 主界面 → 播放页 → 内置浏览器 的顺序切到下一个打开着的页面 */
  'window:switch': void
  /** 设置 modal 打开 / 关闭：主界面主题变化导致页面重新加载时，重新打开 modal */
  'settings:visible': boolean
  'nav:back': void
  'nav:forward': void
  'nav:reload': void
  'video:open': { url: string }
  'main:open-url': { url: string }
  /** 主页面加载的不是 YouTube 应用页面（没有 ytd-app）：主进程交给内置浏览器，主窗口退回 */
  'main:non-app-page': void
  /** 设置 modal 开始 / 结束录制老板键的组合键：录制期间主进程注销老板键，按键由主进程截获（boss-key 9.3） */
  'boss-key:record': boolean
  'player:go-main': void
  'player:toggle-pin': void
  'player:enter-mini': void
  'player:exit-mini': void
  'player:toggle-mini': void
  'player:close': void
  /** 主界面"打开播放页"按钮：把播放页显示到前面（单窗口悬浮窗恢复铺满） */
  'player:open-page': void
  /** 悬浮窗"恢复"：重新铺满主窗口 */
  'player:restore': void
  /** 播放页 header 的设置按钮：切到主窗口并打开设置 modal 的"窗口"分组 */
  'player:open-settings': void
  /** 单窗口：悬浮窗恢复铺满的过渡中，页面已按完整布局渲染完成 */
  'player:float-exit-ready': void
  /** 小窗退出的过渡中，页面已按正常布局渲染完成 */
  'player:mini-exit-ready': void
  'player:video-ratio': number
  'player:float-drag': { phase: FloatDragPhase }
  /** 小窗悬浮条是否显示，macOS 交通灯随之显示 / 隐藏 */
  'player:bar-visible': boolean
  /** 内置浏览器 header：打开主页面 / 前进 / 后退 / 刷新 / 关闭 / 默认浏览器打开 / 设置 */
  'browser:go-main': void
  'browser:back': void
  'browser:forward': void
  'browser:reload': void
  'browser:close': void
  'browser:open-external': void
  'browser:open-settings': void
  /** 主界面"打开浏览器"按钮：把内置浏览器窗口显示到前面 */
  'browser:open-page': void
  'app:theme': 'dark' | 'light'
  'app:log': { level: LogLevel; message: string }
  /** 打开下载管理（主页面上的 modal）：播放页发出时先回到主界面；focus 为要定位的任务 ID */
  'download:open-page': { focus?: string; entry?: DownloadsPageEntry }
  /** 下载管理 modal 打开 / 关闭：主页面重新加载后重新打开它（和 settings:visible 一样） */
  'download:visible': boolean
  /** 本地播放页保存播放进度（download 11.3），ended 为播放结束 */
  'local:position': { id: string; sec: number; ended?: boolean }
  /** 本地播放页的按钮：在线观看、在文件夹中显示、用系统播放器打开、从列表中移除 */
  'local:action': { id: string; action: LocalAction }
  /** 手柄发起的可信输入（specs/2026-12-17-gamepad.md 10.2）：只接受当前响应页面，主进程用 sendInputEvent 发给调用方自己 */
  'gamepad:input': GamepadInput
}

/** 页面 → 主进程，有返回值（ipcRenderer.invoke） */
export interface InvokeChannels {
  'settings:get': { args: void; result: Settings }
  'settings:set': { args: SettingsPatch; result: SettingsSetResult }
  'window-mode:set': { args: WindowMode; result: ModeSwitchResult }
  'app:check-update': { args: void; result: UpdateStatus }
  'app:install-update': { args: void; result: void }
  /** 增量更新的当前状态：页面加载、设置弹窗挂载时读取，之后跟随 patch:status 推送 */
  'app:patch-status': { args: void; result: PatchStatus }
  /** 增量更新后第一次启动时返回新版本号，只返回一次，其它情况为空字符串；主页面据此提示"版本已更新到 vx" */
  'app:patch-applied': { args: void; result: string }
  'app:restart': { args: void; result: void }
  'app:info': { args: void; result: AppInfo }
  'app:open-external': { args: { url: string }; result: void }
  /** 用系统文件管理器打开目录，失败时返回错误信息 */
  'app:open-folder': { args: { folder: AppFolder }; result: { ok: true } | { ok: false; error: string } }
  'account:get': { args: void; result: AccountState }
  /** 默认登录方式：独立登录窗口 */
  'account:sign-in': { args: void; result: void }
  /** 兜底：用本机浏览器登录，进度通过 account:state 推送 */
  'account:browser-login': { args: void; result: void }
  'account:browser-login-cancel': { args: void; result: void }
  /** 兜底：手动导入 Cookie 请求头 */
  'account:import-cookies': { args: { header: string }; result: AccountTask }
  'account:sign-out': { args: void; result: void }
  // ---- 视频下载（specs/2026-12-17-download-videos.md 第 12 节）----
  'download:components': { args: void; result: ComponentsState }
  /** 首次安装组件，进度通过 download:components-state 推送 */
  'download:install-components': { args: void; result: { ok: boolean } }
  /** 设置里的"检查更新"（force 为重新安装当前版本） */
  'download:check-components': { args: { force?: boolean } | void; result: ComponentsState }
  /** 设置"下载 → 组件"里点安装目录：在系统文件管理器里打开 */
  'download:open-component-dir': { args: { name: ComponentName }; result: void }
  /** 手动下载：弹出文件选择框，按上游 SHA-256 校验选中的 zip 后安装（设置 → 下载 → 组件） */
  'download:import-component': { args: { name: ComponentName }; result: { ok: boolean; canceled?: boolean } }
  /** 手动下载：在系统默认浏览器里打开发布页（地址由主进程按来源表生成） */
  'download:open-component-page': { args: { name: ComponentName }; result: void }
  'download:probe': { args: { url: string }; result: ProbeResult }
  /** force：磁盘空间可能不足时用户选了"仍然下载" */
  'download:start': { args: { url: string; quality: DownloadQuality; force?: boolean }; result: DownloadStartResult }
  'download:list': { args: void; result: DownloadTask[] }
  'download:control': { args: { id: string; action: DownloadControlAction }; result: void }
  /** 在文件夹中显示 */
  'download:reveal': { args: { id: string }; result: void }
  /** 用系统播放器打开 */
  'download:open-file': { args: { id: string }; result: { ok: boolean } }
  /** 主进程弹原生目录选择框修改保存位置 */
  'download:choose-dir': { args: void; result: { ok: true; dir: string } | { ok: false } }
  'download:open-dir': { args: void; result: void }
  /** 设置里保存位置的"恢复默认"：改回系统下载目录下的 youtube-desktop。和 choose-dir 一样，路径由主进程决定 */
  'download:reset-dir': { args: void; result: void }
  /** 在播放页播放已下载的视频（download 11.1） */
  'download:play': { args: { id: string }; result: { ok: true } | { ok: false; error: 'not-found' | 'missing' } }
  /** 本地缩略图（宽 480px 的 JPEG data URL），没有时为空 */
  'download:thumb': { args: { id: string }; result: string | null }
  /** 删除文件：移到废纸篓 / 回收站，记录和缩略图一起移除 */
  'download:delete-file': { args: { id: string }; result: { ok: true } | { ok: false; error: 'not-found' | 'trash-failed' } }
  'download:storage': { args: void; result: DownloadStorage }
  /** 下载管理"已下载"的"全部删除"：当前列表里的记录（跟随搜索和筛选），文件移到废纸篓，返回删掉和没删掉的数量 */
  'download:delete-files': { args: { ids: string[] }; result: { deleted: number; failed: number } }
  /** 本地播放页取媒体信息和令牌（只允许本地播放页调用，download 11.2） */
  'local:open': { args: { id: string }; result: LocalOpenResult }
}

/** 主进程 → 页面 */
export interface PushChannels {
  'window:state': WindowState
  'nav:state': NavState
  'main:covered': boolean
  /** 老板键隐藏了窗口：主页面暂停 Shorts 播放，显示后继续（boss-key 3.3） */
  'main:hidden': boolean
  'player:state': PlayerPageState
  'player:main-state': PlayerMainState
  'browser:main-state': BrowserMainState
  'player:hover': HoverState
  'settings:changed': Settings
  /** 窗口缩放变化（百分比）：页面更新 --ytdc-zoom */
  'zoom:changed': number
  /** 快捷键调整缩放后的轻提示 */
  'zoom:tip': ZoomTip
  /** 内置浏览器 header 的状态 */
  'browser:state': BrowserState
  /** 内置浏览器 header 的主题 */
  'browser:theme': 'dark' | 'light'
  'window-mode:switching': boolean
  'update:status': UpdateStatus
  /** 增量包下载好（或被撤回）时推送给主页面 */
  'patch:status': PatchStatus
  /** 主进程请求主页面打开设置 modal（应用菜单"设置…"、播放页设置按钮） */
  'settings:open': { tab?: SettingsTab }
  /** 登录状态、浏览器登录 / 导入 Cookie 的进度 */
  'account:state': AccountState
  /** 录制老板键组合键时的按键结果 */
  'boss-key:capture': BossKeyCapture
  /** 下载任务列表：状态变化立即推送，进度变化每秒最多 4 次（download 12） */
  'download:tasks': DownloadTask[]
  /** 组件状态，含安装进度 */
  'download:components-state': ComponentsState
  /** 主进程请求主页面打开下载管理 modal（header 下载按钮之外的入口：快捷键、菜单、播放页、通知、设置），focus 为要定位的任务 */
  'download:open': { focus?: string }
  /** 手柄：这个页面是不是响应页面、确认键位置（gamepad 6.2） */
  'gamepad:state': GamepadState
  /** 假手柄的按键和摇杆状态：只在未打包时由 globalThis.__ytdcGamepad 发送（gamepad 16.2） */
  'gamepad:dev-pad': GamepadDevPad
}

export type SendChannel = keyof SendChannels
export type InvokeChannel = keyof InvokeChannels
export type PushChannel = keyof PushChannels

const ALL: readonly Role[] = ['main', 'player', 'browser']
const BOTH: readonly Role[] = ['main', 'player']
const MAIN: readonly Role[] = ['main']
const PLAYER: readonly Role[] = ['player']
const BROWSER: readonly Role[] = ['browser']

/** 每个通道允许的调用方（docs 10 "调用方" 列） */
export const SEND_ROLES: Record<SendChannel, readonly Role[]> = {
  'window:minimize': ALL,
  'window:toggle-maximize': ALL,
  'window:close': ALL,
  'window:titlebar-dblclick': ALL,
  // 内置浏览器壳页的手柄选择键也切换页面（gamepad 9.6）
  'window:switch': ALL,
  'settings:visible': MAIN,
  'nav:back': BOTH,
  'nav:forward': BOTH,
  'nav:reload': BOTH,
  'video:open': MAIN,
  'main:open-url': PLAYER,
  'main:non-app-page': MAIN,
  'boss-key:record': MAIN,
  'player:go-main': PLAYER,
  'player:toggle-pin': PLAYER,
  'player:enter-mini': PLAYER,
  'player:exit-mini': PLAYER,
  'player:toggle-mini': PLAYER,
  'player:close': PLAYER,
  'player:open-page': MAIN,
  'player:restore': PLAYER,
  'player:open-settings': PLAYER,
  'player:float-exit-ready': PLAYER,
  'player:mini-exit-ready': PLAYER,
  'player:video-ratio': PLAYER,
  'player:float-drag': PLAYER,
  'player:bar-visible': PLAYER,
  'browser:go-main': BROWSER,
  'browser:back': BROWSER,
  'browser:forward': BROWSER,
  'browser:reload': BROWSER,
  'browser:close': BROWSER,
  'browser:open-external': BROWSER,
  'browser:open-settings': BROWSER,
  'browser:open-page': MAIN,
  'app:theme': BOTH,
  'app:log': ALL,
  'download:open-page': BOTH,
  'download:visible': MAIN,
  // local:* 还要求调用方是本地播放页（主进程按 frame 地址再判断，download 10.5）
  'local:position': PLAYER,
  'local:action': PLAYER,
  'gamepad:input': ALL,
}

export const INVOKE_ROLES: Record<InvokeChannel, readonly Role[]> = {
  'settings:get': MAIN,
  'settings:set': MAIN,
  'window-mode:set': MAIN,
  'app:check-update': MAIN,
  'app:install-update': MAIN,
  'app:patch-status': MAIN,
  'app:patch-applied': MAIN,
  'app:restart': MAIN,
  'app:info': MAIN,
  'app:open-external': MAIN,
  'app:open-folder': MAIN,
  'account:get': MAIN,
  'account:sign-in': MAIN,
  'account:browser-login': MAIN,
  'account:browser-login-cancel': MAIN,
  'account:import-cookies': MAIN,
  'account:sign-out': MAIN,
  // 播放页的画质弹层要用到的通道第一次对 player 开放 invoke（download 12）
  'download:components': BOTH,
  'download:install-components': BOTH,
  'download:check-components': MAIN,
  'download:open-component-dir': MAIN,
  'download:import-component': MAIN,
  'download:open-component-page': MAIN,
  'download:probe': BOTH,
  'download:start': BOTH,
  'download:list': BOTH,
  // 播放页弹层里下载中的暂停、继续、删除
  'download:control': BOTH,
  'download:reveal': MAIN,
  'download:open-file': MAIN,
  'download:choose-dir': MAIN,
  'download:open-dir': MAIN,
  'download:reset-dir': MAIN,
  'download:play': BOTH,
  // 播放页的下载面板也显示封面（本地播放页的 CSP 只放行 data: 图片）
  'download:thumb': BOTH,
  // 播放页下载面板里已下载的"删除"（移到废纸篓，面板里先确认一次）
  'download:delete-file': BOTH,
  // 画质弹层的"保存到"和默认画质也用它
  'download:storage': BOTH,
  'download:delete-files': MAIN,
  'local:open': PLAYER,
}

/** preload 通过 additionalArguments 拿到的启动参数前缀 */
export const ARG_PLATFORM = '--ytdc-platform='
/** macOS 交通灯三个按钮的总宽（pt） */
export const ARG_TL_WIDTH = '--ytdc-tl-width='
/** preload 在页面加载时同步读取当前客户端语言（刷新即可切换语言） */
export const LANGUAGE_CHANNEL = 'app:language'
/** preload 在页面加载时同步读取当前窗口缩放比例；完整导航后窗口的 additionalArguments 是旧值，不能用来初始化 */
export const ZOOM_CHANNEL = 'app:zoom'
/**
 * preload 在页面加载时同步读取主界面主题（浏览器壳页是播放窗口主题），本地页面（启动页、网络错误提示页）按它取色。
 * 主题切换后页面重新加载，而窗口是复用的，所以不能用创建时的 additionalArguments（11.3）
 */
export const THEME_CHANNEL = 'app:main-theme'
/**
 * preload 在页面加载时同步读取广告屏蔽开关（返回 AdblockConfig）。开关切换后页面重新加载，
 * 多窗口模式的播放窗口是复用的，所以不能用创建时的 additionalArguments（ad-block 4.3）
 */
export const ADBLOCK_CHANNEL = 'app:adblock'

import { app, BrowserWindow, globalShortcut, type Input, type WebContents } from 'electron'
import { captureAccelerator } from '../shared/accelerator'
import type { BossKeyCapture } from '../shared/ipc'
import type { MessageKey } from '../shared/i18n'
import type { BossKeySettings } from '../shared/settings'
import { appState } from './app-state'
import { IS_DEV, IS_MAC, presentWindow } from './env'
import { push } from './ipc-router'
import { log } from './log'
import { getMainWindow, mainContents, showMainWindow } from './windows/main-window'

/**
 * 老板键（specs/2026-12-15-boss-key.md）：全局快捷键，隐藏当前显示着的全部窗口，再按一次恢复。
 * 开关和组合键在设置里改（boss-key 第 9 节），默认打开、Control+Shift+V（macOS 上是 ⌃，不是 ⌘）。
 */

interface HiddenSession {
  /** 被老板键隐藏的窗口（按下时可见的窗口；最小化的不算） */
  windows: BrowserWindow[]
  /** 按下时有焦点的本应用窗口，恢复时把它放回最前面 */
  focused: BrowserWindow | null
}

export interface BossKeyHooks {
  /** 进入 / 退出隐藏状态：通知页面暂停或继续播放（appState.hiddenByBossKey 已更新） */
  onHiddenChange(hidden: boolean): void
}

let hooks: BossKeyHooks | null = null
let session: HiddenSession | null = null

/** 设置要求注册的组合键，关闭时为 null */
let desired: string | null = null
/** 实际注册着的组合键。注册失败（被其它应用占用）、录制中时为 null */
let registered: string | null = null
/** 录制组合键（boss-key 9.3）：录制期间注销老板键，结束后按 desired 重新注册 */
let recording: { wc: WebContents; cleanup: () => void } | null = null

const wanted = (cfg: BossKeySettings) => (cfg.enabled ? cfg.accelerator : null)

type RegisterResult = 'ok' | 'taken' | 'invalid'

function register(accelerator: string): RegisterResult {
  let ok = false
  try {
    ok = globalShortcut.register(accelerator, toggleBossKey)
  } catch (e) {
    // accelerator 格式 Electron 不认：设置里校验过，正常不会出现
    log.warn(`[boss] register ${accelerator} threw:`, (e as Error).message)
    return 'invalid'
  }
  if (!ok) {
    // Windows / Linux 上被其它应用占用时返回 false。macOS 上其它应用占用也返回 true，两边都会响应（boss-key 第 4 节）
    log.warn(`[boss] shortcut ${accelerator} not registered (taken by another app?)`)
    return 'taken'
  }
  registered = accelerator
  log.info(`[boss] shortcut ${accelerator} registered`)
  return 'ok'
}

function unregister() {
  if (registered) globalShortcut.unregister(registered)
  registered = null
}

/** app ready 之后调用（globalShortcut 在 ready 之前不能用） */
export function initBossKey(h: BossKeyHooks, cfg: BossKeySettings) {
  hooks = h
  desired = wanted(cfg)
  // 注册失败时只写日志，设置页显示"没有生效"（AppInfo.bossKeyActive），客户端其它功能不受影响
  if (desired) register(desired)
  else log.info('[boss] off')

  // 隐藏期间用户从别的入口把应用叫回来（托盘、Dock、⌘Tab、任务栏、第二个实例的参数），
  // 窗口一获得焦点就按"显示"处理：其余被隐藏的窗口一起恢复，播放继续（boss-key 3.3）
  app.on('browser-window-focus', (_e, win) => {
    if (!session || win.isDestroyed() || !win.isVisible()) return
    log.info('[boss] app brought back while hidden, restoring')
    reveal(win)
  })
  app.on('will-quit', () => unregister())
  // 只在未打包时挂上：自动化脚本用 app.evaluate(() => globalThis.__ytdcBossKey()) 切换，不用真的按键；
  // __ytdcBossKeyRecord(true / false) 相当于设置页点"修改" / 取消
  if (IS_DEV) {
    Object.assign(globalThis, {
      __ytdcBossKey: toggleBossKey,
      __ytdcBossKeyRecord: (on: boolean) => {
        const wc = mainContents()
        if (on && wc) startBossKeyRecording(wc)
        else stopBossKeyRecording()
      },
    })
  }
}

/**
 * 设置里的开关、组合键变化：settings:set 保存之前调用。新的组合键注册不上时恢复原来的注册，
 * 返回错误的词表 key，设置不保存（boss-key 9.4）
 */
export function applyBossKey(cfg: BossKeySettings): MessageKey | null {
  if (recording) stopBossKeyRecording()
  const next = wanted(cfg)
  if (next === registered) {
    desired = next
    return null
  }
  const prev = registered
  unregister()
  if (!next) {
    desired = null
    log.info('[boss] off')
    return null
  }
  const result = register(next)
  if (result === 'ok') {
    desired = next
    return null
  }
  if (prev) register(prev)
  return result === 'taken' ? 'bossKeyTaken' : 'settingsErrorBossKey'
}

/** 设置打开了、组合键也注册上了（录制中暂时注销的也算） */
export function isBossKeyActive() {
  return !!desired && (registered === desired || !!recording)
}

// ---- 录制组合键（boss-key 9.3）----

/**
 * 设置页点"修改"：在主页面的 before-input-event 里截获按键。
 * preventDefault 后页面收不到按键，应用菜单的快捷键（⌘Q、⌘W 等）也不会触发（Electron 文档）；
 * 客户端自己的 before-input-event 快捷键（Ctrl+Tab、缩放、开发者工具）检查 defaultPrevented 后跳过。
 * 老板键自己要先注销，否则按下当前组合键会直接把窗口隐藏。
 */
export function startBossKeyRecording(wc: WebContents) {
  if (recording?.wc === wc) return
  if (recording) stopBossKeyRecording()
  unregister()
  const onInput = (e: Electron.Event, input: Input) => {
    if (input.type !== 'keyDown' && input.type !== 'keyUp') return
    e.preventDefault()
    // 只看按下：松开时不更新显示，否则用户还没看清"不能用"的提示，松开修饰键就把它冲掉了
    if (input.type === 'keyUp' || input.isAutoRepeat) return
    if (input.code === 'Escape') return finish({ state: 'cancel' })
    const result = captureAccelerator(input)
    if (result.state === 'done') finish(result)
    else push(wc, 'boss-key:capture', result)
  }
  // 切到别的应用时结束录制：录制期间老板键是注销的，不能一直不恢复
  const win = BrowserWindow.fromWebContents(wc)
  const onLeave = () => finish({ state: 'cancel' })
  wc.prependListener('before-input-event', onInput)
  win?.on('blur', onLeave)
  wc.on('did-navigate', onLeave)
  wc.on('destroyed', onLeave)
  recording = {
    wc,
    cleanup: () => {
      wc.off('before-input-event', onInput)
      wc.off('did-navigate', onLeave)
      wc.off('destroyed', onLeave)
      if (win && !win.isDestroyed()) win.off('blur', onLeave)
    },
  }
  // 录制状态以主进程为准：页面收到 pending 就显示"请按下组合键"
  push(wc, 'boss-key:capture', { state: 'pending', accelerator: '' })
  log.info('[boss] recording shortcut')
}

/** 设置页取消录制、关闭设置 */
export function stopBossKeyRecording() {
  if (recording) finish({ state: 'cancel' })
}

/** 结束录制：先按 desired 重新注册老板键，再把结果推给页面（done 之后页面会用 settings:set 保存新组合键） */
function finish(result: BossKeyCapture) {
  const r = recording
  if (!r) return
  recording = null
  r.cleanup()
  if (desired && registered !== desired) register(desired)
  log.info(`[boss] recording ${result.state === 'done' ? `captured ${result.accelerator}` : 'canceled'}`)
  if (!r.wc.isDestroyed()) push(r.wc, 'boss-key:capture', result)
}

// ---- 隐藏与显示 ----

/** 不按时间防抖：每次触发都切换，连按两次都生效（boss-key 3.4） */
export function toggleBossKey() {
  if (session) reveal(null)
  else if (!hasShownWindow() && getMainWindow()) summonMain()
  else conceal()
}

/** 有没有用户看得见的窗口：托盘里的主窗口、最小化的窗口都不算（Windows 上最小化的窗口 isVisible() 也为真） */
function hasShownWindow() {
  return BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())
}

/**
 * 没有看得见的窗口（主窗口隐藏到了托盘、都最小化了）时，老板键就是"显示客户端"，和点托盘图标一样。
 * 以前这时会进入隐藏状态但一个窗口都没记下，再按也只恢复这些"没有的窗口"，客户端怎么按都叫不出来（boss-key 3.2）
 */
function summonMain() {
  // macOS 上应用可能处在 app.hide() 之后的状态（如 ⌘H），先取消隐藏再聚焦，否则窗口显示不出来
  if (IS_MAC) app.show()
  showMainWindow()
  log.info('[boss] no window shown, showing main window')
}

function conceal() {
  const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible())
  const focusedWin = BrowserWindow.getFocusedWindow()
  const focused = focusedWin && windows.includes(focusedWin) ? focusedWin : null
  session = { windows, focused }
  // 先通知页面暂停，再隐藏窗口：页面收消息不受窗口可见性影响，声音不会在窗口消失后还响一下
  appState.hiddenByBossKey = true
  hooks?.onHiddenChange(true)
  if (IS_MAC) {
    // macOS 用系统的"隐藏应用"（同 ⌘H）：焦点交还给之前的应用，菜单栏不再显示本应用；
    // 全屏窗口也能隐藏。单独 hide() 全屏窗口会留下一个黑屏的空间（boss-key 3.2）
    app.hide()
  } else {
    // 最后隐藏有焦点的窗口：先隐藏它的话，系统会把焦点交给下一个还显示着的本应用窗口
    for (const w of windows) if (w !== focused) w.hide()
    focused?.hide()
  }
  log.info(`[boss] hide ${windows.length} window(s)`)
}

/** focusedNow：隐藏期间用户已经从别的入口叫回来、正获得焦点的窗口；null 表示再按一次老板键 */
function reveal(focusedNow: BrowserWindow | null) {
  const s = session
  if (!s) return
  // 先清掉状态：下面聚焦窗口会再触发 browser-window-focus
  session = null
  const windows = s.windows.filter((w) => !w.isDestroyed())
  if (IS_MAC) app.show()
  else for (const w of windows) if (!w.isVisible()) w.showInactive()
  // app.show() 只恢复窗口、不激活应用（2026-12 实测），需要再聚焦一个窗口才会到最前面。
  // 原来有焦点的优先；按下时焦点在别的应用里，就用主窗口
  const main = getMainWindow()
  const target = focusedNow ?? s.focused ?? (main && windows.includes(main) ? main : windows.at(-1))
  if (target && !target.isDestroyed()) presentWindow(target)
  appState.hiddenByBossKey = false
  hooks?.onHiddenChange(false)
  log.info(`[boss] show ${windows.length} window(s)${focusedNow ? ' (brought back elsewhere)' : ''}`)
}

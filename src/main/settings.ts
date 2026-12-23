import { app } from 'electron'
import { detectLanguage, isLanguage } from '../shared/i18n'
import { applySettingsPatch, normalizeSettings, type Settings, type WindowMode } from '../shared/settings'
import type { SettingsSetResult } from '../shared/ipc'
import { IS_MAC } from './env'
import { getStore } from './store'
import { log } from './log'

type Listener = (next: Settings, prev: Settings) => void

class SettingsService {
  private current: Settings
  private listeners = new Set<Listener>()

  constructor() {
    const raw = getStore().get('settings') as Record<string, unknown> | undefined
    const { settings, fixed } = normalizeSettings(raw)
    if (fixed.length) log.warn('[settings] invalid values reset to default:', fixed.join(', '))
    // v1 → v2：macOS 上"关闭主窗口时"以前只支持隐藏，配置里的 quit 都是默认值，迁移为隐藏到托盘
    if (IS_MAC && (!raw || raw.version !== 2) && settings.closeMainWindow === 'quit') {
      settings.closeMainWindow = 'tray'
      log.info('[settings] migrated macOS closeMainWindow to tray')
    }
    // 配置里没有有效的语言（新安装、旧配置）时按系统语言选择，之后存进配置，不再跟随系统变化
    if (!isLanguage(raw?.language)) {
      const system = app.getPreferredSystemLanguages()
      settings.language = detectLanguage(system)
      log.info('[settings] language from system:', system.join(',') || '(none)', '->', settings.language)
    }
    this.current = settings
    getStore().set('settings', settings)
  }

  get(): Settings {
    return structuredClone(this.current)
  }

  /** settings:set：白名单字段，校验失败不保存 */
  set(patch: unknown): SettingsSetResult {
    const result = applySettingsPatch(this.current, patch)
    if (!result.ok) return result
    this.commit(result.settings)
    return { ok: true, settings: this.get() }
  }

  /** 只给窗口模式切换流程使用（docs 9.1 第 5 步） */
  setWindowMode(mode: WindowMode) {
    this.commit({ ...this.current, windowMode: mode })
  }

  /** 只给 download:choose-dir 使用：保存位置只能来自主进程的原生对话框（download 13） */
  setDownloadDir(dir: string) {
    this.commit({ ...this.current, download: { ...this.current.download, dir } })
  }

  onChange(fn: Listener) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: Settings) {
    const prev = this.current
    this.current = next
    getStore().set('settings', next)
    for (const fn of this.listeners) {
      try {
        fn(this.get(), prev)
      } catch (e) {
        log.error('[settings] listener failed', e)
      }
    }
  }
}

let instance: SettingsService | null = null
export function settings(): SettingsService {
  instance ??= new SettingsService()
  return instance
}

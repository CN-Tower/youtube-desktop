import { applySettingsPatch, normalizeSettings, type Settings, type WindowMode } from '../shared/settings'
import type { SettingsSetResult } from '../shared/ipc'
import { getStore } from './store'
import { log } from './log'

type Listener = (next: Settings, prev: Settings) => void

class SettingsService {
  private current: Settings
  private listeners = new Set<Listener>()

  constructor() {
    const { settings, fixed } = normalizeSettings(getStore().get('settings'))
    if (fixed.length) log.warn('[settings] invalid values reset to default:', fixed.join(', '))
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

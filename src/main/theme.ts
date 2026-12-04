import { nativeTheme, type Session } from 'electron'
import { setSessionCookie } from './cookies'
import { log } from './log'
import { settings } from './settings'
import { getStore } from './store'

export type Theme = 'dark' | 'light'

/** 最近一次页面上报的主题（app:theme）；启动时从 electron-store 恢复，还没有记录时按系统主题 */
let current: Theme | null = null

/** 应用启动、创建窗口之前调用：按主界面主题设置（固定或跟随系统）初始化 */
export function initTheme() {
  const resolved = resolveMainTheme()
  current = resolved
  getStore().set('theme', resolved)
  return true
}

export function currentTheme(): Theme {
  return current ?? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
}

export function setCurrentTheme(theme: Theme) {
  if (current === theme) return
  current = theme
  getStore().set('theme', theme)
}

/** 窗口 / 播放视图的底色：页面加载出来之前显示，避免浅色主题下黑屏 */
export function themeBackground(theme: Theme = currentTheme()): string {
  return theme === 'dark' ? '#0f0f0f' : '#ffffff'
}

/** 主界面实际使用的主题：固定浅色 / 深色优先，否则跟随系统 */
export function resolveMainTheme(): Theme {
  const mode = settings().get().mainTheme
  if (mode === 'light' || mode === 'dark') return mode
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

/** 播放页实际使用的主题：设置里的浅色 / 深色优先，否则跟随主界面主题 */
export function effectivePlayerTheme(): Theme {
  const mode = settings().get().playerTheme
  return mode === 'light' || mode === 'dark' ? mode : resolveMainTheme()
}

/** 把 PREF 的 f6 字段改成主题对应值：深色 400、浅色 80000 */
export function prefValueWithTheme(value: string, theme: Theme) {
  const f6 = theme === 'dark' ? '400' : '80000'
  return /(^|&)f6=/.test(value) ? value.replace(/(^|&)f6=[^&]*/, `$1f6=${f6}`) : `${value}${value ? '&' : ''}f6=${f6}`
}

/**
 * 启动时把记住的主题写回 YouTube 的 PREF cookie（只改 f6，保留其它字段和过期时间）。
 * 上一次切换时 YouTube 的 cookie 可能没有落盘，或者页面自己的设置不同；不写回的话打开后会又变回旧主题。
 * 可能有 hostOnly 和 domain 两份 PREF，全部更新，避免请求里取到旧值。
 */
export async function applyThemeCookie(ses: Session, theme: Theme = currentTheme()) {
  try {
    const cookies = await ses.cookies.get({ name: 'PREF' })
    if (!cookies.length) {
      const value = prefValueWithTheme('', theme)
      await ses.cookies.set({ url: 'https://www.youtube.com/', name: 'PREF', value, path: '/', secure: true })
      log.info(`[theme] PREF created (${theme})`)
      return
    }
    let changed = false
    for (const c of cookies) {
      const value = prefValueWithTheme(c.value, theme)
      if (value === c.value) continue
      await setSessionCookie(ses, c, value)
      changed = true
    }
    if (changed) log.info(`[theme] PREF updated to ${theme}`)
  } catch (e) {
    log.warn('[theme] failed to update PREF cookie:', (e as Error).message)
  }
}

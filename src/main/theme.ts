import { nativeTheme, type Session } from 'electron'
import { log } from './log'
import { settings } from './settings'
import { getStore } from './store'

export type Theme = 'dark' | 'light'

/** 最近一次页面上报的主题（app:theme）；启动时从 electron-store 恢复，还没有记录时按系统主题 */
let current: Theme | null = null

/** 应用启动、创建窗口之前调用：恢复上次记住的主题，返回是否有记录 */
export function initTheme() {
  const saved = getStore().get('theme')
  if (saved === 'dark' || saved === 'light') {
    current = saved
    return true
  }
  return false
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

/** 播放页实际使用的主题：设置里的浅色 / 深色优先，否则跟随主窗口 */
export function effectivePlayerTheme(): Theme {
  const mode = settings().get().playerTheme
  return mode === 'light' || mode === 'dark' ? mode : currentTheme()
}

function prefValueWithTheme(value: string, theme: Theme) {
  const f6 = theme === 'dark' ? '400' : '80000'
  return /(^|&)f6=/.test(value) ? value.replace(/(^|&)f6=[^&]*/, `$1f6=${f6}`) : `${value}${value ? '&' : ''}f6=${f6}`
}

/**
 * 启动时把记住的主题写回 YouTube 的 PREF cookie（只改 f6，保留其它字段和过期时间）。
 * 上一次切换时 YouTube 的 cookie 可能没有落盘，或者页面自己的设置不同；不写回的话打开后会又变回旧主题。
 */
export async function applyThemeCookie(ses: Session, theme: Theme = currentTheme()) {
  try {
    const [existing] = await ses.cookies.get({ name: 'PREF' })
    const value = prefValueWithTheme(existing?.value ?? '', theme)
    if (existing?.value === value) return
    await ses.cookies.set({
      url: 'https://www.youtube.com/',
      name: 'PREF',
      value,
      domain: existing?.domain,
      path: existing?.path ?? '/',
      secure: existing?.secure ?? true,
      httpOnly: existing?.httpOnly ?? false,
      expirationDate: existing?.expirationDate,
      sameSite: existing?.sameSite ?? 'unspecified',
    })
    log.info(`[theme] PREF updated to ${theme}`)
  } catch (e) {
    log.warn('[theme] failed to update PREF cookie:', (e as Error).message)
  }
}

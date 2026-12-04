import { setSessionCookie } from './cookies'
import { log } from './log'
import { playerSession, youtubeSession } from './session'
import { effectivePlayerTheme, prefValueWithTheme } from './theme'

/**
 * 播放页使用独立分区（PREF 主题可以和主窗口不同）。打开播放页前把主分区的 Cookie 复制过去，
 * 保留登录态；PREF 的 f6 改成播放页主题。清空再复制，避免旧的 PREF / 账号状态残留。
 */
function prefTheme(value?: string) {
  const m = value?.match(/(?:^|&)f6=([^&]*)/)
  if (m?.[1] === '400') return 'dark'
  if (m?.[1] === '80000') return 'light'
  return null
}

export async function syncPlayerSession() {
  const from = youtubeSession()
  const to = playerSession()
  let cookies
  try {
    cookies = await from.cookies.get({})
  } catch (e) {
    log.warn('[player-session] read cookies failed:', (e as Error).message)
    return
  }
  if (!cookies.length) return

  const theme = effectivePlayerTheme()
  // 主题变化时清一次 HTTP 缓存，避免重新加载时拿到旧主题的页面
  const currentPref = await to.cookies.get({ name: 'PREF' }).catch(() => [])
  if (prefTheme(currentPref[0]?.value) !== theme) await to.clearCache().catch(() => {})

  await to.clearStorageData({ storages: ['cookies'] }).catch(() => {})
  let ok = 0
  let fail = 0
  for (const c of cookies) {
    const value = c.name === 'PREF' ? prefValueWithTheme(c.value, theme) : c.value
    try {
      await setSessionCookie(to, c, value)
      ok++
    } catch {
      fail++
    }
  }
  await to.cookies.flushStore().catch(() => {})
  log.info(`[player-session] synced ${ok} cookies${fail ? `, ${fail} failed` : ''} (theme=${theme})`)
}

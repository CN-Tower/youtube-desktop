import { app, session, type Session } from 'electron'
import { languageDef, prefValueWithLanguage, type Language } from '../shared/i18n'
import type { ProxySettings } from '../shared/settings'
import { setSessionCookie } from './cookies'
import { IS_DEV } from './env'
import { log } from './log'

export const PARTITION = 'persist:youtube'
/** 播放页使用独立分区，PREF 主题可以和主窗口不同；打开前从主分区同步 Cookie（docs 8.10） */
export const PARTITION_PLAYER = 'persist:youtube-player'

/**
 * UA：使用 Electron 默认的 UA（Chromium 实际版本 + Electron 标识），与 Client Hints（Chromium 品牌）一致。
 *
 * 文档原方案是伪装成 Chrome（去掉 Electron 标识），实测（docs 17.2）伪装后 YouTube 在播放约 45s 时拒绝视频流
 * （ump.spsrejectfailure，"出了点问题"），保留 Electron 标识则正常；伪装对 Google 登录也没有帮助（仍被拒绝）。
 * 这里只去掉应用名那一段（产品名不进 UA），其余保持原样，不做任何伪装。
 */
export function setupUserAgent() {
  // 默认格式：… (KHTML, like Gecko) <应用名>/<版本> Chrome/<版本> Electron/<版本> Safari/537.36
  app.userAgentFallback = app.userAgentFallback.replace(/(\(KHTML, like Gecko\)) .*? (Chrome\/)/, '$1 $2')
}

const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'mediaKeySystem'])

export function youtubeSession(): Session {
  return session.fromPartition(PARTITION)
}

export function playerSession(): Session {
  return session.fromPartition(PARTITION_PLAYER)
}

function setupPermissions(ses: Session) {
  // 权限：只放行播放需要的，其余（通知、定位、摄像头、麦克风…）一律拒绝
  ses.setPermissionRequestHandler((_wc, permission, cb) => {
    const ok = ALLOWED_PERMISSIONS.has(permission)
    if (!ok) log.info('[session] permission denied:', permission)
    cb(ok)
  })
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))
}

export async function setupSession(proxy: ProxySettings, language: Language) {
  log.info('[session] user agent:', app.userAgentFallback)
  applySessionLanguage(language)
  setupPermissions(youtubeSession())
  setupPermissions(playerSession())
  await applyProxy(proxy)
}

/** 运行时切换语言：更新两个分区的 Accept-Language，下次加载生效 */
export function applySessionLanguage(language: Language) {
  const accept = languageDef(language).accept
  for (const ses of [youtubeSession(), playerSession()]) ses.setUserAgent(app.userAgentFallback, accept)
}

/** 把界面语言写进 PREF 的 hl 字段（Accept-Language 在 setupSession 里设置） */
export async function applyLanguageCookie(ses: Session, language: Language) {
  try {
    const cookies = await ses.cookies.get({ name: 'PREF' })
    let changed = false
    for (const c of cookies) {
      const value = prefValueWithLanguage(c.value, language)
      if (value === c.value) continue
      await setSessionCookie(ses, c, value)
      changed = true
    }
    if (changed) log.info('[session] language:', language)
  } catch (e) {
    log.warn('[session] failed to update language cookie:', (e as Error).message)
  }
}

/** 实际生效的代理设置（开发时 YTDC_PROXY 覆盖用户设置），网络错误提示页用来给出对应的提示 */
export function effectiveProxy(proxy: ProxySettings): ProxySettings {
  const devProxy = IS_DEV ? process.env.YTDC_PROXY : undefined
  return devProxy ? { mode: 'custom', url: devProxy } : proxy
}

export async function applyProxy(proxy: ProxySettings) {
  // 开发时可以用 YTDC_PROXY 临时指定代理，不写入用户设置（docs 13.1）
  const devProxy = IS_DEV ? process.env.YTDC_PROXY : undefined
  for (const ses of [youtubeSession(), playerSession()]) {
    if (devProxy) {
      await ses.setProxy({ mode: 'fixed_servers', proxyRules: devProxy, proxyBypassRules: '<local>' })
    } else if (proxy.mode === 'system') {
      await ses.setProxy({ mode: 'system' })
    } else if (proxy.mode === 'direct') {
      await ses.setProxy({ mode: 'direct' })
    } else {
      await ses.setProxy({ mode: 'fixed_servers', proxyRules: proxy.url, proxyBypassRules: '<local>' })
    }
    await ses.closeAllConnections()
  }
  log.info('[session] proxy mode:', devProxy ? 'dev-env' : proxy.mode)
}

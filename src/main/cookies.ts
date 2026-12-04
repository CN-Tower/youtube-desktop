import type { Cookie, CookiesSetDetails, Session } from 'electron'

/** 用 cookie 自己的域名 / 路径构造校验用的 URL */
function cookieUrl(c: Cookie) {
  const domain = (c.domain || 'www.youtube.com').replace(/^\./, '')
  return `https://${domain}${c.path || '/'}`
}

/** 写回一个 cookie：hostOnly 时不能带 domain，否则会生成另一个 cookie（PREF 会出现两份） */
export async function setSessionCookie(ses: Session, c: Cookie, value = c.value) {
  const opts: CookiesSetDetails = {
    url: cookieUrl(c),
    name: c.name,
    value,
    path: c.path || '/',
    secure: c.secure,
    httpOnly: c.httpOnly,
    expirationDate: c.expirationDate,
    sameSite: c.sameSite,
  }
  if (!c.hostOnly && c.domain) opts.domain = c.domain
  await ses.cookies.set(opts)
}

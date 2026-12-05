import { expect, test } from '@playwright/test'
import { hasSessionCookie, isAccountDomain, isYouTubeCookieDomain, parseCookieHeader, signinUrl } from '../../src/shared/account'
import { classify } from '../../src/shared/urls'

test('parseCookieHeader accepts a bare value, a Cookie: line and a full header block', () => {
  const pairs = [
    { name: 'SID', value: 'a=b' },
    { name: '__Secure-1PSID', value: 'x' },
    { name: 'LOGIN_INFO', value: 'q' },
  ]
  expect(parseCookieHeader('SID=a=b; __Secure-1PSID=x; LOGIN_INFO="q"')).toEqual(pairs)
  expect(parseCookieHeader('Cookie: SID=a=b; __Secure-1PSID=x; LOGIN_INFO=q')).toEqual(pairs)
  const block = ':authority: www.youtube.com\r\naccept: text/html\r\ncookie: SID=a=b; __Secure-1PSID=x; LOGIN_INFO=q\r\nuser-agent: test'
  expect(parseCookieHeader(block)).toEqual(pairs)
})

test('parseCookieHeader drops invalid names, empty values and duplicates', () => {
  expect(parseCookieHeader('')).toEqual([])
  expect(parseCookieHeader('   \n ')).toEqual([])
  expect(parseCookieHeader('=x; bad name=1; EMPTY=; SID=1; SID=2')).toEqual([{ name: 'SID', value: '1' }])
})

test('hasSessionCookie needs one of the SID cookies', () => {
  expect(hasSessionCookie([{ name: 'SAPISID' }, { name: 'LOGIN_INFO' }])).toBe(false)
  expect(hasSessionCookie([{ name: '__Secure-3PSID' }])).toBe(true)
})

test('account cookie domains', () => {
  expect(isAccountDomain('.youtube.com')).toBe(true)
  expect(isAccountDomain('accounts.google.com')).toBe(true)
  expect(isAccountDomain('google.com.evil.example')).toBe(false)
  expect(isAccountDomain('notyoutube.com')).toBe(false)
  expect(isYouTubeCookieDomain('www.youtube.com')).toBe(true)
  expect(isYouTubeCookieDomain('.google.com')).toBe(false)
})

test('signinUrl is an interactive Google sign-in that returns to YouTube', () => {
  const url = signinUrl('zh-TW')
  expect(classify(url).kind).toBe('login')
  const u = new URL(url)
  expect(u.searchParams.get('passive')).toBe('false')
  expect(u.searchParams.get('service')).toBe('youtube')
  expect(u.searchParams.get('hl')).toBe('zh-TW')
  const next = new URL(u.searchParams.get('continue')!)
  expect(next.origin).toBe('https://www.youtube.com')
  expect(next.pathname).toBe('/signin')
})

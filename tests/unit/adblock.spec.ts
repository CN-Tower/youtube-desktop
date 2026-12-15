import { expect, test } from '@playwright/test'
import { AD_NETWORK_URL_PATTERNS, AD_PRUNE_RULES, isBlockedAdRequest } from '../../src/shared/adblock'

test('blocks ad reporting requests on www.youtube.com', () => {
  expect(isBlockedAdRequest('https://www.youtube.com/pagead/adview?ai=x')).toBe(true)
  expect(isBlockedAdRequest('https://www.youtube.com/pagead/interaction/?ai=x')).toBe(true)
  expect(isBlockedAdRequest('https://www.youtube.com/youtubei/v1/player/ad_break?prettyPrint=false')).toBe(true)
  expect(isBlockedAdRequest('https://www.youtube.com/api/stats/ads?ver=2&ns=1')).toBe(true)
  expect(isBlockedAdRequest('https://www.youtube.com/pcs/activeview?xai=x')).toBe(true)
})

test('never blocks decoy requests used to detect blockers', () => {
  expect(isBlockedAdRequest('https://www.youtube.com/api/stats/atr?ns=yt&el=detailpage')).toBe(false)
  expect(isBlockedAdRequest('https://static.doubleclick.net/instream/ad_status.js')).toBe(false)
})

test('leaves normal requests alone', () => {
  expect(isBlockedAdRequest('https://www.youtube.com/youtubei/v1/player?prettyPrint=false')).toBe(false)
  expect(isBlockedAdRequest('https://www.youtube.com/api/stats/watchtime?ns=yt')).toBe(false)
  expect(isBlockedAdRequest('https://www.youtube.com/api/stats/qoe?fmt=1')).toBe(false)
  expect(isBlockedAdRequest('https://www.youtube.com/watch?v=pagead')).toBe(false)
  expect(isBlockedAdRequest('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1')).toBe(false)
  // 只拦 www.youtube.com：其它主机上同名路径不归这里管
  expect(isBlockedAdRequest('https://example.com/pagead/adview')).toBe(false)
  expect(isBlockedAdRequest('not a url')).toBe(false)
  expect(isBlockedAdRequest('wss://www.youtube.com/pagead/x')).toBe(false)
})

test('every webRequest pattern is a www.youtube.com match pattern that the exact check also blocks', () => {
  for (const pattern of AD_NETWORK_URL_PATTERNS) {
    expect(pattern).toMatch(/^\*:\/\/www\.youtube\.com\/\S+\*$/)
    // 把末尾的 * 换成一段具体路径，精确判断也要拦：两边的规则不能对不上
    expect(isBlockedAdRequest(pattern.replace('*://', 'https://').replace(/\*$/, 'x'))).toBe(true)
  }
})

test('prune rules use the supported syntax', () => {
  for (const { path, guard } of AD_PRUNE_RULES) {
    // guard 从要删字段所在的对象出发，只能是属性名
    if (guard) expect(guard.split('.').every((s) => s.length > 0 && s !== '[]' && s !== '[-]')).toBe(true)
    const segs = path.split('.')
    expect(segs.every((s) => s.length > 0)).toBe(true)
    // [-] 后面只能跟属性名，且不能是最后一段
    const i = segs.indexOf('[-]')
    if (i >= 0) {
      expect(i).toBeLessThan(segs.length - 1)
      expect(segs.slice(i + 1).some((s) => s === '[]' || s === '[-]')).toBe(false)
    }
    expect(segs[segs.length - 1]).not.toBe('[]')
  }
})

test('player ad fields are only pruned from real player responses', () => {
  const player = AD_PRUNE_RULES.filter((r) => /(^|\.)(adPlacements|adSlots|playerAds|adBreakHeartbeatParams)$/.test(r.path))
  expect(player.length).toBe(12)
  expect(player.every((r) => r.guard === 'streamingData.serverAbrStreamingUrl')).toBe(true)
})

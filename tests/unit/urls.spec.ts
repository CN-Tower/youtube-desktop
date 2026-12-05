import { expect, test } from '@playwright/test'
import { classify, externalRedirectTarget, isShortsUrl, withStartTime } from '../../src/shared/urls'

test('externalRedirectTarget (YouTube /redirect 中转)', () => {
  const target = 'https://policies.google.com/terms?hl=zh-CN'
  expect(externalRedirectTarget(`https://www.youtube.com/redirect?event=guide&q=${encodeURIComponent(target)}`)).toBe(target)
  // 指回 YouTube 的中转不拦截
  expect(externalRedirectTarget(`https://www.youtube.com/redirect?q=${encodeURIComponent('https://www.youtube.com/t/terms')}`)).toBeNull()
  expect(externalRedirectTarget('https://www.youtube.com/watch?v=jNQXAC9IVRw')).toBeNull()
  expect(externalRedirectTarget('https://policies.google.com/terms')).toBeNull()
  expect(externalRedirectTarget('not a url')).toBeNull()
})

test.describe('classify (docs 7.8 URL 分类)', () => {
  const cases: [string, string, string?][] = [
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw&pp=abc&t=30s', 'video', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=30s&pp=abc'],
    ['https://www.youtube.com/watch?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf', 'video'],
    ['https://youtu.be/jNQXAC9IVRw?t=5', 'video', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=5'],
    ['https://www.youtube.com/shorts/abcdefghijk', 'video'],
    ['https://m.youtube.com/live/abcdefghijk', 'video', 'https://www.youtube.com/live/abcdefghijk'],
    ['https://www.youtube.com/embed/jNQXAC9IVRw', 'video', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
    ['https://www.youtube.com/@channel/live', 'site'],
    ['https://www.youtube.com/playlist?list=PL1', 'site'],
    ['https://www.youtube.com/results?search_query=x', 'site'],
    ['https://accounts.google.com/ServiceLogin', 'login'],
    ['https://accounts.google.com.hk/x', 'login'],
    ['https://example.com/', 'external'],
    // 只做客户端跳转到站外的站内中转页（左侧导航底部的"广告"）
    ['https://www.youtube.com/ads/', 'external', 'https://www.youtube.com/ads/'],
    ['https://youtube.com/ads', 'external', 'https://youtube.com/ads'],
    ['https://www.youtube.com/adsense', 'site'],
    // 左侧导航底部的非应用页面（没有默认 header）：保留原地址交给内置浏览器
    ['https://www.youtube.com/about/copyright/', 'external', 'https://www.youtube.com/about/copyright/'],
    ['https://www.youtube.com/About', 'external', 'https://www.youtube.com/About'],
    ['https://www.youtube.com/t/contact_us/', 'external', 'https://www.youtube.com/t/contact_us/'],
    ['https://www.youtube.com/t/terms', 'external', 'https://www.youtube.com/t/terms'],
    ['https://www.youtube.com/creators/', 'external', 'https://www.youtube.com/creators/'],
    ['https://www.youtube.com/howyoutubeworks?utm_source=ythp', 'external', 'https://www.youtube.com/howyoutubeworks?utm_source=ythp'],
    ['https://www.youtube.com/intl/zh-CN/howyoutubeworks/', 'external', 'https://www.youtube.com/intl/zh-CN/howyoutubeworks/'],
    ['https://m.youtube.com/t/terms', 'external', 'https://m.youtube.com/t/terms'],
    // 应用页面：留在主窗口
    ['https://www.youtube.com/new', 'site'],
    ['https://www.youtube.com/premium', 'site'],
    ['https://www.youtube.com/trust/', 'site'],
    ['mailto:a@b.c', 'external'],
    ['javascript:alert(1)', 'invalid'],
    ['file:///etc/passwd', 'invalid'],
    ['about:blank', 'blank'],
  ]
  for (const [input, kind, url] of cases) {
    test(`${kind}: ${input}`, () => {
      const r = classify(input)
      expect(r.kind).toBe(kind)
      if (url) expect(r.url).toBe(url)
    })
  }
})

test.describe('isShortsUrl (docs 7.14)', () => {
  const cases: [string, boolean][] = [
    ['https://www.youtube.com/shorts/abcdefghijk', true],
    ['https://www.youtube.com/shorts/abcdefghijk/', true],
    ['https://m.youtube.com/shorts/abcdefghijk?feature=share', true],
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw', false],
    ['https://youtu.be/jNQXAC9IVRw', false],
    ['https://www.youtube.com/shorts/', false],
    ['https://www.youtube.com/shorts/abc', false],
    ['https://www.youtube.com/results?search_query=shorts', false],
    ['not a url', false],
  ]
  for (const [input, expected] of cases) {
    test(`${expected ? 'shorts' : 'not shorts'}: ${input}`, () => {
      expect(isShortsUrl(input)).toBe(expected)
    })
  }
})

test('withStartTime replaces t', () => {
  expect(withStartTime('https://www.youtube.com/watch?v=jNQXAC9IVRw&t=30s', 125.7)).toBe(
    'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=125s',
  )
})

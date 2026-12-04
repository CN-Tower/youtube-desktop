import { expect, test } from '@playwright/test'
import { classify, withStartTime } from '../../src/shared/urls'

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

test('withStartTime replaces t', () => {
  expect(withStartTime('https://www.youtube.com/watch?v=jNQXAC9IVRw&t=30s', 125.7)).toBe(
    'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=125s',
  )
})

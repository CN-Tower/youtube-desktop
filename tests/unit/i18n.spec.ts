import { expect, test } from '@playwright/test'
import en from '../../src/shared/i18n/en.json' with { type: 'json' }
import zh from '../../src/shared/i18n/zh.json' with { type: 'json' }
import zhTW from '../../src/shared/i18n/zh-TW.json' with { type: 'json' }
import { detectLanguage, isLanguage, LANGUAGES, prefValueWithLanguage, translate } from '../../src/shared/i18n'
import { applySettingsPatch, DEFAULT_SETTINGS, normalizeSettings } from '../../src/shared/settings'

test('every message table has the same keys as zh.json', () => {
  const keys = Object.keys(zh).sort()
  expect(Object.keys(en).sort()).toEqual(keys)
  expect(Object.keys(zhTW).sort()).toEqual(keys)
})

test('every translation keeps the same {placeholders} as zh.json', () => {
  const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const [key, text] of Object.entries(zh)) {
    expect(names(en[key as keyof typeof en]), `en ${key}`).toEqual(names(text))
    expect(names(zhTW[key as keyof typeof zhTW]), `zh-TW ${key}`).toEqual(names(text))
  }
})

test('traditional chinese is a selectable language', () => {
  expect(LANGUAGES.map((l) => l.id)).toContain('zh-TW')
  expect(isLanguage('zh-TW')).toBe(true)
  expect(isLanguage('zh-tw')).toBe(false)
  expect(translate('zh-TW', 'tabGeneral')).toBe('一般')
  expect(translate('zh-TW', 'menuQuit', { name: 'YouTube Desktop' })).toBe('結束 YouTube Desktop')
  expect(prefValueWithLanguage('f6=400&hl=zh-CN', 'zh-TW')).toBe('f6=400&hl=zh-TW')
})

test('settings accept and persist zh-TW', () => {
  const r = applySettingsPatch(DEFAULT_SETTINGS, { language: 'zh-TW' })
  expect(r.ok).toBe(true)
  if (r.ok) expect(r.settings.language).toBe('zh-TW')
  expect(normalizeSettings({ language: 'zh-TW' }).settings.language).toBe('zh-TW')
  const bad = applySettingsPatch(DEFAULT_SETTINGS, { language: 'ja' })
  expect(bad.ok).toBe(false)
  if (!bad.ok) expect(translate('zh-TW', bad.error)).toBe('語言選項不正確')
})

test('detectLanguage picks the first supported system language, defaulting to zh', () => {
  expect(detectLanguage(['en-US', 'zh-Hans-CN'])).toBe('en')
  expect(detectLanguage(['en-GB'])).toBe('en')
  expect(detectLanguage(['zh-Hans-CN'])).toBe('zh')
  expect(detectLanguage(['zh-CN'])).toBe('zh')
  expect(detectLanguage(['zh_SG'])).toBe('zh')
  expect(detectLanguage(['zh-Hant-TW'])).toBe('zh-TW')
  expect(detectLanguage(['zh-HK'])).toBe('zh-TW')
  expect(detectLanguage(['zh-Hant'])).toBe('zh-TW')
  expect(detectLanguage(['zh-Hans-HK'])).toBe('zh')
  expect(detectLanguage(['ja-JP', 'en-US'])).toBe('en')
  expect(detectLanguage(['ja-JP', 'fr-FR'])).toBe('zh')
  expect(detectLanguage([])).toBe('zh')
})

import { expect, test } from '@playwright/test'
import { applySettingsPatch, DEFAULT_SETTINGS, isValidProxyUrl, normalizeSettings } from '../../src/shared/settings'

test('proxy url validation', () => {
  expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true)
  expect(isValidProxyUrl('socks5://127.0.0.1:7890')).toBe(true)
  expect(isValidProxyUrl('127.0.0.1:7890')).toBe(false)
  expect(isValidProxyUrl('http://127.0.0.1:70000')).toBe(false)
})

test('settings:set drops unknown fields and cannot change windowMode', () => {
  const r = applySettingsPatch(DEFAULT_SETTINGS, { windowMode: 'single', foo: 1, closeMainWindow: 'tray' })
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.settings.windowMode).toBe('single')
    expect(r.settings.closeMainWindow).toBe('tray')
    expect('foo' in r.settings).toBe(false)
  }
})

test('invalid custom proxy is rejected', () => {
  const r = applySettingsPatch(DEFAULT_SETTINGS, { proxy: { mode: 'custom', url: 'nope' } })
  expect(r.ok).toBe(false)
})

test('normalizeSettings resets invalid values', () => {
  const { settings, fixed } = normalizeSettings({ windowMode: 'weird', proxy: { mode: 'custom', url: 'bad' } })
  expect(settings.windowMode).toBe('single')
  expect(settings.proxy.mode).toBe('system')
  expect(fixed).toEqual(['windowMode', 'proxy'])
})

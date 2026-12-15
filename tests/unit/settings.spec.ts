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

test('zoom only accepts supported steps', () => {
  const ok = applySettingsPatch(DEFAULT_SETTINGS, { zoom: 125 })
  expect(ok.ok).toBe(true)
  if (ok.ok) expect(ok.settings.zoom).toBe(125)
  expect(applySettingsPatch(DEFAULT_SETTINGS, { zoom: 130 }).ok).toBe(false)
  expect(applySettingsPatch(DEFAULT_SETTINGS, { zoom: '125' }).ok).toBe(false)
})

test('normalizeSettings resets invalid values', () => {
  const { settings, fixed } = normalizeSettings({ windowMode: 'weird', zoom: 130, proxy: { mode: 'custom', url: 'bad' } })
  expect(settings.windowMode).toBe('single')
  expect(settings.zoom).toBe(100)
  expect(settings.proxy.mode).toBe('system')
  expect(fixed).toEqual(['windowMode', 'zoom', 'proxy'])
})

test('devMode is a boolean, off by default', () => {
  expect(DEFAULT_SETTINGS.devMode).toBe(false)
  const ok = applySettingsPatch(DEFAULT_SETTINGS, { devMode: true })
  expect(ok.ok).toBe(true)
  if (ok.ok) expect(ok.settings.devMode).toBe(true)
  const bad = applySettingsPatch(DEFAULT_SETTINGS, { devMode: 'yes' })
  expect(bad.ok).toBe(false)
  if (!bad.ok) expect(bad.error).toBe('settingsErrorDevMode')
  expect(normalizeSettings({}).settings.devMode).toBe(false)
  expect(normalizeSettings({ devMode: true }).settings.devMode).toBe(true)
  expect(normalizeSettings({ devMode: 1 }).fixed).toEqual(['devMode'])
})

test('adBlock is a boolean, on by default; old configs without it stay on', () => {
  expect(DEFAULT_SETTINGS.adBlock).toBe(true)
  const off = applySettingsPatch(DEFAULT_SETTINGS, { adBlock: false })
  expect(off.ok).toBe(true)
  if (off.ok) expect(off.settings.adBlock).toBe(false)
  const bad = applySettingsPatch(DEFAULT_SETTINGS, { adBlock: 'off' })
  expect(bad.ok).toBe(false)
  if (!bad.ok) expect(bad.error).toBe('settingsErrorAdBlock')
  expect(normalizeSettings({ version: 2, language: 'zh' }).settings.adBlock).toBe(true)
  expect(normalizeSettings({ adBlock: false }).settings.adBlock).toBe(false)
  expect(normalizeSettings({ adBlock: 0 }).fixed).toEqual(['adBlock'])
})

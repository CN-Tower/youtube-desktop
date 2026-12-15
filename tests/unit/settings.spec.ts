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

test('bossKey is on with Control+Shift+V by default; old configs without it get the default', () => {
  expect(DEFAULT_SETTINGS.bossKey).toEqual({ enabled: true, accelerator: 'Control+Shift+V' })
  const { settings, fixed } = normalizeSettings({})
  expect(settings.bossKey).toEqual({ enabled: true, accelerator: 'Control+Shift+V' })
  expect(fixed).toEqual([])
})

test('bossKey patch can change only the switch or only the shortcut', () => {
  const off = applySettingsPatch(DEFAULT_SETTINGS, { bossKey: { enabled: false } })
  expect(off.ok && off.settings.bossKey).toEqual({ enabled: false, accelerator: 'Control+Shift+V' })
  const changed = applySettingsPatch(DEFAULT_SETTINGS, { bossKey: { accelerator: 'shift+ctrl+k' } })
  // 保存规范写法
  expect(changed.ok && changed.settings.bossKey).toEqual({ enabled: true, accelerator: 'Control+Shift+K' })
  // 不改原对象
  expect(DEFAULT_SETTINGS.bossKey.accelerator).toBe('Control+Shift+V')
})

test('bossKey patch returns the specific reason for unusable shortcuts', () => {
  const reason = (patch: unknown) => {
    const r = applySettingsPatch(DEFAULT_SETTINGS, { bossKey: patch })
    return r.ok ? null : r.error
  }
  expect(reason({ accelerator: 'Shift+K' })).toBe('bossKeyErrorModifier')
  expect(reason({ accelerator: 'Control+C' })).toBe('bossKeyErrorSystem')
  expect(reason({ accelerator: 'Control+Tab' })).toBe('bossKeyErrorApp')
  expect(reason({ accelerator: 'Control+Bogus' })).toBe('settingsErrorBossKey')
  expect(reason({ accelerator: 7 })).toBe('settingsErrorBossKey')
  expect(reason({ enabled: 'yes' })).toBe('settingsErrorBossKey')
  expect(reason(null)).toBe('settingsErrorBossKey')
})

test('normalizeSettings resets the broken half of bossKey only', () => {
  const badKey = normalizeSettings({ bossKey: { enabled: false, accelerator: 'Control+C' } })
  expect(badKey.settings.bossKey).toEqual({ enabled: false, accelerator: 'Control+Shift+V' })
  expect(badKey.fixed).toEqual(['bossKey'])
  const badSwitch = normalizeSettings({ bossKey: { enabled: 1, accelerator: 'Alt+Super+K' } })
  expect(badSwitch.settings.bossKey).toEqual({ enabled: true, accelerator: 'Alt+Super+K' })
  expect(badSwitch.fixed).toEqual(['bossKey'])
  expect(normalizeSettings({ bossKey: 'x' }).fixed).toEqual(['bossKey'])
})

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

// ---- 视频下载（specs/2026-12-17-download-videos.md 第 13 节）----

test('download settings default to system downloads dir, 1080p, 2 at a time, no account, notify on', () => {
  expect(DEFAULT_SETTINGS.download).toEqual({ dir: '', quality: '1080', concurrency: 2, useAccount: false, notify: true })
  // 旧配置里没有下载设置：读出来是默认值，不算修复
  const { settings, fixed } = normalizeSettings({ version: 2, language: 'zh' })
  expect(settings.download).toEqual(DEFAULT_SETTINGS.download)
  expect(fixed).toEqual([])
})

test('download patch changes quality, concurrency, useAccount and notify', () => {
  const r = applySettingsPatch(DEFAULT_SETTINGS, { download: { quality: 'audio-m4a', concurrency: 3, useAccount: true, notify: false } })
  expect(r.ok && r.settings.download).toEqual({ dir: '', quality: 'audio-m4a', concurrency: 3, useAccount: true, notify: false })
  // 只改一项，其它保持
  const one = applySettingsPatch(DEFAULT_SETTINGS, { download: { concurrency: 1 } })
  expect(one.ok && one.settings.download).toEqual({ ...DEFAULT_SETTINGS.download, concurrency: 1 })
  // 不改原对象
  expect(DEFAULT_SETTINGS.download.concurrency).toBe(2)
})

test('download patch rejects illegal quality and concurrency', () => {
  const error = (patch: unknown) => {
    const r = applySettingsPatch(DEFAULT_SETTINGS, { download: patch })
    return r.ok ? null : r.error
  }
  expect(error({ quality: '4320' })).toBe('settingsErrorDownload')
  expect(error({ quality: 1080 })).toBe('settingsErrorDownload')
  expect(error({ concurrency: 0 })).toBe('settingsErrorDownload')
  expect(error({ concurrency: 4 })).toBe('settingsErrorDownload')
  expect(error({ concurrency: '2' })).toBe('settingsErrorDownload')
  expect(error({ useAccount: 'yes' })).toBe('settingsErrorDownload')
  expect(error({ notify: 1 })).toBe('settingsErrorDownload')
  expect(error(null)).toBe('settingsErrorDownload')
  expect(error('x')).toBe('settingsErrorDownload')
})

test('download patch cannot set the save dir (only download:choose-dir can)', () => {
  const r = applySettingsPatch(DEFAULT_SETTINGS, { download: { dir: '/etc' } })
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.error).toBe('settingsErrorDownload')
  // 和合法字段一起传也整体拒绝
  expect(applySettingsPatch(DEFAULT_SETTINGS, { download: { quality: '720', dir: '' } }).ok).toBe(false)
})

test('normalizeSettings keeps a valid absolute dir and resets an invalid one', () => {
  expect(normalizeSettings({ download: { dir: '/Users/me/Movies' } }).settings.download.dir).toBe('/Users/me/Movies')
  expect(normalizeSettings({ download: { dir: 'D:\\Videos' } }).settings.download.dir).toBe('D:\\Videos')
  expect(normalizeSettings({ download: { dir: 'D:/Videos' } }).settings.download.dir).toBe('D:/Videos')
  expect(normalizeSettings({ download: { dir: '\\\\nas\\share\\videos' } }).settings.download.dir).toBe('\\\\nas\\share\\videos')
  expect(normalizeSettings({ download: { dir: '' } }).settings.download.dir).toBe('')
  for (const dir of ['relative/dir', '~/Downloads', 'C:', 42, '/a\nb']) {
    const { settings, fixed } = normalizeSettings({ download: { dir } })
    expect(settings.download.dir, String(dir)).toBe('')
    expect(fixed, String(dir)).toEqual(['download'])
  }
})

test('normalizeSettings resets only the broken download fields', () => {
  const { settings, fixed } = normalizeSettings({ download: { quality: '4320', concurrency: 3, notify: false } })
  expect(settings.download).toEqual({ dir: '', quality: '1080', concurrency: 3, useAccount: false, notify: false })
  expect(fixed).toEqual(['download'])
  // 只有部分字段：其余取默认值
  const partial = normalizeSettings({ download: { useAccount: true } })
  expect(partial.settings.download).toEqual({ ...DEFAULT_SETTINGS.download, useAccount: true })
  expect(partial.fixed).toEqual([])
  expect(normalizeSettings({ download: 'x' }).fixed).toEqual(['download'])
})

test('gamepad is on with the bottom button as confirm by default; old configs without it get the default', () => {
  expect(DEFAULT_SETTINGS.gamepad).toEqual({ enabled: true, confirm: 'south' })
  const { settings, fixed } = normalizeSettings({ version: 2 })
  expect(settings.gamepad).toEqual({ enabled: true, confirm: 'south' })
  expect(fixed).toEqual([])
})

test('gamepad patch can change only the switch or only the confirm button', () => {
  const off = applySettingsPatch(DEFAULT_SETTINGS, { gamepad: { enabled: false } })
  expect(off.ok && off.settings.gamepad).toEqual({ enabled: false, confirm: 'south' })
  const east = applySettingsPatch(DEFAULT_SETTINGS, { gamepad: { confirm: 'east' } })
  expect(east.ok && east.settings.gamepad).toEqual({ enabled: true, confirm: 'east' })
  // 不影响原来的对象
  expect(DEFAULT_SETTINGS.gamepad.confirm).toBe('south')
})

test('gamepad patch rejects illegal values', () => {
  for (const gamepad of [null, 'on', { enabled: 'yes' }, { confirm: 'west' }, { confirm: 0 }]) {
    const r = applySettingsPatch(DEFAULT_SETTINGS, { gamepad })
    expect(r.ok, JSON.stringify(gamepad)).toBe(false)
    if (!r.ok) expect(r.error).toBe('settingsErrorGamepad')
  }
})

test('normalizeSettings resets only the broken gamepad field', () => {
  const a = normalizeSettings({ gamepad: { enabled: false, confirm: 'north' } })
  expect(a.settings.gamepad).toEqual({ enabled: false, confirm: 'south' })
  expect(a.fixed).toEqual(['gamepad'])
  const b = normalizeSettings({ gamepad: 'bad' })
  expect(b.settings.gamepad).toEqual({ enabled: true, confirm: 'south' })
  expect(b.fixed).toEqual(['gamepad'])
  const c = normalizeSettings({ gamepad: { confirm: 'east' } })
  expect(c.settings.gamepad).toEqual({ enabled: true, confirm: 'east' })
  expect(c.fixed).toEqual([])
})

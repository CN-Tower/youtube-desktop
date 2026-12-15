import { expect, test } from '@playwright/test'
import {
  bossKeyProblem,
  captureAccelerator,
  DEFAULT_BOSS_KEY,
  displayAccelerator,
  keyFromCode,
  normalizeAccelerator,
  parseAccelerator,
  primaryModifierHint,
} from '../../src/shared/accelerator'

const key = (code: string, mods: Partial<{ control: boolean; alt: boolean; shift: boolean; meta: boolean }> = {}) => ({
  code,
  control: false,
  alt: false,
  shift: false,
  meta: false,
  ...mods,
})

test('keyFromCode maps physical keys to accelerator key names', () => {
  expect(keyFromCode('KeyV')).toBe('V')
  expect(keyFromCode('Digit7')).toBe('7')
  expect(keyFromCode('F12')).toBe('F12')
  expect(keyFromCode('F24')).toBe('F24')
  expect(keyFromCode('F25')).toBeNull()
  expect(keyFromCode('Numpad5')).toBe('num5')
  expect(keyFromCode('ArrowUp')).toBe('Up')
  expect(keyFromCode('Minus')).toBe('-')
  expect(keyFromCode('Backquote')).toBe('`')
  expect(keyFromCode('Escape')).toBeNull()
  expect(keyFromCode('ShiftLeft')).toBeNull()
})

test('normalizeAccelerator orders modifiers and accepts aliases', () => {
  expect(normalizeAccelerator('Control+Shift+V')).toBe('Control+Shift+V')
  expect(normalizeAccelerator('shift+ctrl+v')).toBe('Control+Shift+V')
  expect(normalizeAccelerator('Cmd+Option+K')).toBe('Alt+Super+K')
  expect(normalizeAccelerator('Meta+Control+f5')).toBe('Control+Super+F5')
  expect(normalizeAccelerator('Control+-')).toBe('Control+-')
  expect(normalizeAccelerator('Alt+Super+num0')).toBe('Alt+Super+num0')
})

test('normalizeAccelerator rejects malformed input', () => {
  expect(normalizeAccelerator('')).toBeNull()
  expect(normalizeAccelerator('Control+Shift')).toBeNull() // 没有主键
  expect(normalizeAccelerator('Control+Control+V')).toBeNull()
  expect(normalizeAccelerator('Control+V+Shift')).toBeNull() // 主键要在最后
  expect(normalizeAccelerator('Control+V+K')).toBeNull()
  expect(normalizeAccelerator('Control+Bogus')).toBeNull()
  expect(normalizeAccelerator('CommandOrControl+V')).toBeNull()
  expect(normalizeAccelerator('Control+')).toBeNull()
  expect(normalizeAccelerator(42)).toBeNull()
  expect(normalizeAccelerator(`Control+${'A'.repeat(80)}`)).toBeNull()
})

test('parseAccelerator keeps modifier-only strings for the recorder', () => {
  expect(parseAccelerator('Shift+Control')).toEqual({ mods: ['Control', 'Shift'], key: null })
  expect(parseAccelerator('')).toBeNull()
})

test('default boss key is allowed', () => {
  expect(bossKeyProblem(DEFAULT_BOSS_KEY)).toBeNull()
  expect(bossKeyProblem('Control+Alt+K')).toBeNull()
  expect(bossKeyProblem('Alt+Super+B')).toBeNull()
  expect(bossKeyProblem('Control+F9')).toBeNull()
})

test('boss key needs a modifier other than Shift', () => {
  expect(bossKeyProblem('V')).toBe('bossKeyErrorModifier')
  expect(bossKeyProblem('Shift+V')).toBe('bossKeyErrorModifier')
  expect(bossKeyProblem('F9')).toBe('bossKeyErrorModifier')
  expect(bossKeyProblem('Control+Shift')).toBe('bossKeyErrorKey')
  expect(bossKeyProblem('nonsense')).toBe('bossKeyErrorKey')
})

test("boss key cannot take the client's own shortcuts", () => {
  for (const acc of ['Control+Tab', 'Super+R', 'Control+R', 'Super+,', 'Super+[', 'Alt+Left', 'Control+=', 'Super+-', 'Control+0', 'Control+Shift+I', 'Alt+Super+I', 'Super+Shift+=']) {
    expect(bossKeyProblem(acc), acc).toBe('bossKeyErrorApp')
  }
})

test('boss key cannot take common editing and system shortcuts', () => {
  for (const acc of ['Control+C', 'Super+V', 'Control+Z', 'Super+Q', 'Super+W', 'Super+H', 'Control+Space', 'Super+Tab', 'Alt+Tab', 'Alt+F4', 'Super+Shift+4', 'Control+Shift+Z']) {
    expect(bossKeyProblem(acc), acc).toBe('bossKeyErrorSystem')
  }
  // 多一个修饰键就不再是复制粘贴
  expect(bossKeyProblem('Control+Alt+C')).toBeNull()
  expect(bossKeyProblem('Control+Shift+C')).toBeNull()
})

test('captureAccelerator: modifiers alone are pending', () => {
  expect(captureAccelerator(key('ControlLeft', { control: true }))).toEqual({ state: 'pending', accelerator: 'Control' })
  expect(captureAccelerator(key('ShiftRight', { control: true, shift: true }))).toEqual({ state: 'pending', accelerator: 'Control+Shift' })
  expect(captureAccelerator(key('MetaLeft', { meta: true }))).toEqual({ state: 'pending', accelerator: 'Super' })
})

test('captureAccelerator: a usable combo is done, by physical key', () => {
  expect(captureAccelerator(key('KeyV', { control: true, shift: true }))).toEqual({ state: 'done', accelerator: 'Control+Shift+V' })
  // macOS 按住 Option 时 key 是 "√"，按 code 取主键
  expect(captureAccelerator(key('KeyK', { alt: true, meta: true }))).toEqual({ state: 'done', accelerator: 'Alt+Super+K' })
})

test('captureAccelerator: unusable combos are invalid with a reason', () => {
  expect(captureAccelerator(key('KeyV'))).toEqual({ state: 'invalid', accelerator: 'V', error: 'bossKeyErrorModifier' })
  expect(captureAccelerator(key('KeyC', { control: true }))).toEqual({ state: 'invalid', accelerator: 'Control+C', error: 'bossKeyErrorSystem' })
  expect(captureAccelerator(key('Tab', { control: true }))).toEqual({ state: 'invalid', accelerator: 'Control+Tab', error: 'bossKeyErrorApp' })
  expect(captureAccelerator(key('IntlRo', { control: true }))).toEqual({ state: 'invalid', accelerator: 'Control', error: 'bossKeyErrorKey' })
})

test('displayAccelerator follows platform conventions', () => {
  expect(displayAccelerator('Control+Shift+V', 'darwin')).toBe('⌃⇧V')
  expect(displayAccelerator('Alt+Super+Up', 'darwin')).toBe('⌥⌘↑')
  expect(displayAccelerator('Control+Shift+V', 'win32')).toBe('Ctrl+Shift+V')
  expect(displayAccelerator('Super+Alt+num5', 'win32')).toBe('Alt+Win+Num5')
  expect(displayAccelerator('Super+F1', 'linux')).toBe('Super+F1')
  // 录制中只按了修饰键
  expect(displayAccelerator('Control+Shift', 'darwin')).toBe('⌃⇧')
  expect(displayAccelerator('Control+Shift', 'win32')).toBe('Ctrl+Shift+')
  expect(displayAccelerator('', 'win32')).toBe('')
})

test('primaryModifierHint lists the modifiers a boss key may use', () => {
  expect(primaryModifierHint('darwin')).toBe('⌃ / ⌥ / ⌘')
  expect(primaryModifierHint('win32')).toBe('Ctrl / Alt / Win')
})

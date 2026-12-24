import { expect, test } from '@playwright/test'
import { frontRole, nextWindow } from '../../src/shared/window-switch'

test('three pages open: main → player → browser → main', () => {
  const open = { player: true, browser: true }
  expect(nextWindow('main', open)).toBe('player')
  expect(nextWindow('player', open)).toBe('browser')
  expect(nextWindow('browser', open)).toBe('main')
})

test('two pages open: switch back and forth', () => {
  expect(nextWindow('main', { player: true, browser: false })).toBe('player')
  expect(nextWindow('player', { player: true, browser: false })).toBe('main')
  expect(nextWindow('main', { player: false, browser: true })).toBe('browser')
  expect(nextWindow('browser', { player: false, browser: true })).toBe('main')
})

test('only main open: nothing to switch to', () => {
  expect(nextWindow('main', { player: false, browser: false })).toBeNull()
})

test('front page in single-window mode: browser page, then covering player, then main (float counts as main)', () => {
  expect(frontRole({ browser: true, player: true })).toBe('browser')
  expect(frontRole({ browser: false, player: true })).toBe('player')
  expect(frontRole({ browser: false, player: false })).toBe('main')
})

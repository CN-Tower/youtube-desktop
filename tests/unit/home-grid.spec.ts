import { expect, test } from '@playwright/test'
import { HOME_GRID_MIN_COLUMNS, homeGridColumns } from '../../src/shared/home-grid'

test('breakpoints without persistent guide', () => {
  expect(homeGridColumns(1199, 0)).toBe(3)
  expect(homeGridColumns(1200, 0)).toBe(4)
  expect(homeGridColumns(1499, 0)).toBe(4)
  expect(homeGridColumns(1500, 0)).toBe(5)
  expect(homeGridColumns(1000, 0)).toBe(3)
  expect(homeGridColumns(2560, 0)).toBe(5)
})

test('breakpoints subtract the persistent guide width', () => {
  expect(homeGridColumns(1439, 240)).toBe(3)
  expect(homeGridColumns(1440, 240)).toBe(4)
  expect(homeGridColumns(1739, 240)).toBe(4)
  expect(homeGridColumns(1740, 240)).toBe(5)
})

test('invalid guide width is treated as 0', () => {
  expect(homeGridColumns(1200, NaN)).toBe(4)
  expect(homeGridColumns(1200, -240)).toBe(4)
  expect(homeGridColumns(1200, Infinity)).toBe(4)
  expect(homeGridColumns(1200, 0)).toBe(4)
})

test('never goes below the minimum columns', () => {
  expect(homeGridColumns(320, 0)).toBe(HOME_GRID_MIN_COLUMNS)
  expect(homeGridColumns(-100, 0)).toBe(HOME_GRID_MIN_COLUMNS)
})

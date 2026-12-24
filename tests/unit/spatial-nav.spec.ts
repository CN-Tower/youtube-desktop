import { expect, test } from '@playwright/test'
import { nearest, pickNext, type NavCandidate, type NavRect } from '../../src/shared/spatial-nav'

const r = (x: number, y: number, w: number, h: number): NavRect => ({ x, y, w, h })
const c = (rect: NavRect, region = 'content'): NavCandidate => ({ rect, region })

/** 三列网格：每张卡片 300×250，间距 20，左上角 (240, 100) */
function grid(rows: number, cols = 3) {
  const out: NavCandidate[] = []
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) out.push(c(r(240 + j * 320, 100 + i * 270, 300, 250)))
  return out
}

test('three-column grid: down lands right below, right lands on the neighbour', () => {
  const cards = grid(3)
  expect(pickNext(cards[1]!.rect, 'down', cards, 'content')).toBe(4)
  expect(pickNext(cards[1]!.rect, 'right', cards, 'content')).toBe(2)
  expect(pickNext(cards[1]!.rect, 'left', cards, 'content')).toBe(0)
  expect(pickNext(cards[4]!.rect, 'up', cards, 'content')).toBe(1)
  // 最后一列向右、最后一行向下没有目标
  expect(pickNext(cards[2]!.rect, 'right', cards, 'content')).toBe(-1)
  expect(pickNext(cards[7]!.rect, 'down', cards, 'content')).toBe(-1)
})

test('grid: a nearer diagonal card does not beat the one in the same column', () => {
  // 正下方的卡片比斜下方的稍远（下一行错开排列），仍然选正下方
  const from = r(240, 100, 300, 250)
  const below = c(r(240, 400, 300, 250))
  const diagonal = c(r(560, 360, 300, 250))
  expect(pickNext(from, 'down', [diagonal, below], 'content')).toBe(1)
})

test('guide plus grid: left from the first column enters the guide, guide moves stay in the guide', () => {
  const guide = [0, 1, 2, 3].map((i) => c(r(0, 60 + i * 40, 220, 40), 'guide'))
  const cards = grid(2)
  const all = [...guide, ...cards]
  // 第一列第二行向左：落在左侧菜单里纵向最近的一项
  const hit = pickNext(cards[3]!.rect, 'left', all, 'content')
  expect(hit).toBeGreaterThanOrEqual(0)
  expect(all[hit]!.region).toBe('guide')
  // 菜单里向下：下一项，不跳进内容区
  expect(pickNext(guide[1]!.rect, 'down', all, 'guide')).toBe(2)
  // 菜单最后一项向下：同区域没有了，才看全部
  expect(all[pickNext(guide[3]!.rect, 'down', all, 'guide')]!.region).toBe('content')
})

test('first row up: chips in the content area before the header', () => {
  const header = [c(r(400, 0, 400, 56), 'header'), c(r(1100, 8, 40, 40), 'header')]
  const chips = [c(r(240, 60, 80, 32)), c(r(330, 60, 80, 32)), c(r(420, 60, 80, 32))]
  const cards = grid(1).map((x) => ({ ...x, rect: { ...x.rect, y: 110 } }))
  const all = [...header, ...chips, ...cards]
  const up = pickNext(cards[0]!.rect, 'up', all, 'content')
  expect(all[up]!.region).toBe('content')
  expect(all[up]!.rect.h).toBe(32)
  // 再向上才到 header
  expect(all[pickNext(all[up]!.rect, 'up', all, 'content')]!.region).toBe('header')
})

test('a row of small buttons moves one by one', () => {
  const buttons = [0, 1, 2, 3, 4].map((i) => c(r(100 + i * 44, 10, 36, 36), 'header'))
  expect(pickNext(buttons[2]!.rect, 'right', buttons, 'header')).toBe(3)
  expect(pickNext(buttons[2]!.rect, 'left', buttons, 'header')).toBe(1)
  expect(pickNext(buttons[2]!.rect, 'down', buttons, 'header')).toBe(-1)
})

test('player plus right-hand recommendations: right enters the list near the top, down goes below the player', () => {
  const player = c(r(24, 72, 860, 484))
  const recs = [0, 1, 2, 3, 4].map((i) => c(r(908, 72 + i * 100, 400, 94)))
  const title = c(r(24, 572, 860, 40))
  const all = [player, ...recs, title]
  expect(pickNext(player.rect, 'right', all, 'content')).toBeGreaterThanOrEqual(1)
  expect(pickNext(player.rect, 'down', all, 'content')).toBe(6)
  expect(pickNext(recs[2]!.rect, 'left', all, 'content')).toBe(0)
})

test('an element that contains the current one is not a move target', () => {
  const inner = r(100, 100, 50, 50)
  const outer = c(r(80, 80, 300, 300))
  expect(pickNext(inner, 'down', [outer], 'content')).toBe(-1)
  expect(pickNext(inner, 'right', [outer], 'content')).toBe(-1)
})

test('no candidates', () => {
  expect(pickNext(r(0, 0, 10, 10), 'down', [], 'content')).toBe(-1)
})

test('same-region preference is limited to one screen', () => {
  const from = r(0, 0, 100, 40)
  const far = c(r(0, 3000, 100, 40), 'guide')
  const other = c(r(0, 60, 100, 40), 'content')
  expect(pickNext(from, 'down', [far, other], 'guide', 800)).toBe(1)
  expect(pickNext(from, 'down', [far, other], 'guide')).toBe(0)
})

test('nearest picks the candidate closest to a point', () => {
  const list = [c(r(0, 0, 10, 10)), c(r(100, 100, 10, 10)), c(r(50, 0, 10, 10))]
  expect(nearest({ x: 95, y: 95 }, list)).toBe(1)
  expect(nearest({ x: 52, y: 5 }, list)).toBe(2)
  expect(nearest({ x: 0, y: 0 }, [])).toBe(-1)
})

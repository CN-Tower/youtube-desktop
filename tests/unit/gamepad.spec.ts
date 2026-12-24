import { expect, test } from '@playwright/test'
import {
  actionKey,
  bindingFor,
  devPadToRaw,
  GAMEPAD_ACTIONS,
  GAMEPAD_KEYS,
  GAMEPAD_MAP,
  isGamepadKey,
  PAD_BUTTONS,
  PadTracker,
  parseGamepadInput,
  REPEAT_MOVE,
  rightStick,
  scrollSpeed,
  stickDirection,
  type GamepadPage,
  type GamepadScene,
  type PadButton,
  type PadEvent,
  type RawPad,
} from '../../src/shared/gamepad'

/** 标准布局的手柄：pressed 为按下的按钮序号，values 为模拟量（扳机），axes 为摇杆 */
function pad(opts: { pressed?: number[]; values?: Record<number, number>; axes?: number[]; index?: number; mapping?: string } = {}): RawPad {
  const buttons = Array.from({ length: 17 }, (_, i) => {
    const value = opts.values?.[i] ?? (opts.pressed?.includes(i) ? 1 : 0)
    return { pressed: value >= 0.5 || !!opts.pressed?.includes(i), value }
  })
  return { index: opts.index ?? 0, mapping: opts.mapping ?? 'standard', buttons, axes: opts.axes ?? [0, 0, 0, 0] }
}

const noRepeat = () => null
const names = (events: PadEvent[]) => events.map((e) => `${e.kind}:${e.button}`)

test('stick: dead zone, press threshold and hysteresis', () => {
  expect(stickDirection(0.2, 0, null)).toBeNull()
  expect(stickDirection(0.5, 0, null)).toBeNull()
  expect(stickDirection(0.65, 0, null)).toBe('right')
  expect(stickDirection(0, -0.7, null)).toBe('up')
  expect(stickDirection(0, 0.7, null)).toBe('down')
  // 按下后降到 0.4 以上仍然按着，降到 0.4 以下松开
  expect(stickDirection(0.45, 0, 'right')).toBe('right')
  expect(stickDirection(0.35, 0, 'right')).toBeNull()
})

test('stick: one axis must clearly dominate', () => {
  // 45° 斜推：两个轴差不多，不算任何方向
  expect(stickDirection(0.6, 0.6, null)).toBeNull()
  expect(stickDirection(0.75, 0.6, null)).toBe('right')
  // 已经按着时斜推保持原方向
  expect(stickDirection(0.6, 0.6, 'down')).toBe('down')
})

test('stick: changing direction while held releases the old one and presses the new one', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ axes: [0.9, 0, 0, 0] })], 0, noRepeat))).toEqual(['press:right'])
  expect(names(t.update([pad({ axes: [0, 0.9, 0, 0] })], 16, noRepeat))).toEqual(['release:right', 'press:down'])
  expect(names(t.update([pad()], 32, noRepeat))).toEqual(['release:down'])
})

test('d-pad and left stick are merged into one set of directions', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ pressed: [13] })], 0, noRepeat))).toEqual(['press:down'])
  // 十字键按着时再推摇杆同一方向：不再算一次
  expect(names(t.update([pad({ pressed: [13], axes: [0, 0.9, 0, 0] })], 16, noRepeat))).toEqual([])
  expect(names(t.update([pad({ axes: [0, 0.9, 0, 0] })], 32, noRepeat))).toEqual([])
  expect(names(t.update([pad()], 48, noRepeat))).toEqual(['release:down'])
})

test('triggers: 0.5 presses, below 0.3 releases', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ values: { 7: 0.4 } })], 0, noRepeat))).toEqual([])
  expect(names(t.update([pad({ values: { 7: 0.55 } })], 16, noRepeat))).toEqual(['press:rt'])
  expect(names(t.update([pad({ values: { 7: 0.35 } })], 32, noRepeat))).toEqual([])
  expect(names(t.update([pad({ values: { 7: 0.2 } })], 48, noRepeat))).toEqual(['release:rt'])
  expect(names(t.update([pad({ values: { 6: 0.9 } })], 64, noRepeat))).toEqual(['press:lt'])
})

test('held buttons repeat after the delay, then at the interval', () => {
  const t = new PadTracker()
  const repeat = (b: PadButton) => (b === 'down' ? REPEAT_MOVE : null)
  const held = [pad({ pressed: [13, 0] })]
  expect(names(t.update(held, 1000, repeat))).toEqual(['press:confirm', 'press:down'])
  expect(names(t.update(held, 1399, repeat))).toEqual([])
  expect(names(t.update(held, 1400, repeat))).toEqual(['repeat:down'])
  expect(names(t.update(held, 1510, repeat))).toEqual([])
  expect(names(t.update(held, 1520, repeat))).toEqual(['repeat:down'])
  expect(names(t.update(held, 1640, repeat))).toEqual(['repeat:down'])
  // 确认键不重复
  expect(names(t.update(held, 5000, repeat))).toEqual(['repeat:down'])
})

test('baseline: buttons already held when becoming the responder must be released first', () => {
  const t = new PadTracker()
  const held = [pad({ pressed: [8] })]
  t.baseline(held)
  expect(names(t.update(held, 0, noRepeat))).toEqual([])
  expect(names(t.update(held, 500, noRepeat))).toEqual([])
  expect(names(t.update([pad()], 600, noRepeat))).toEqual([])
  expect(names(t.update(held, 700, noRepeat))).toEqual(['press:select'])
})

test('reset stops repeating without release events', () => {
  const t = new PadTracker()
  const held = [pad({ pressed: [12] })]
  t.update(held, 0, () => REPEAT_MOVE)
  expect(t.busy).toBe(true)
  t.reset()
  expect(t.busy).toBe(false)
  expect(names(t.update(held, 1000, () => REPEAT_MOVE))).toEqual([])
  expect(names(t.update([pad()], 1100, () => REPEAT_MOVE))).toEqual([])
})

test('several pads (or a driver-made virtual copy) are merged: one press counts once', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ index: 0, pressed: [0] }), pad({ index: 1, pressed: [0] })], 0, noRepeat))).toEqual(['press:confirm'])
  // 一个先松开、另一个还按着：仍然按着
  expect(names(t.update([pad({ index: 0 }), pad({ index: 1, pressed: [0] })], 16, noRepeat))).toEqual([])
  expect(names(t.update([pad({ index: 0 }), pad({ index: 1 })], 32, noRepeat))).toEqual(['release:confirm'])
  // 另一个手柄也能操作
  expect(names(t.update([pad({ index: 0 }), pad({ index: 1, pressed: [9] })], 48, noRepeat))).toEqual(['press:menu'])
})

test('non-standard pads are ignored', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ mapping: '', pressed: [0, 13] })], 0, noRepeat))).toEqual([])
})

test('confirm position: south makes A confirm and B back, east swaps them', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ pressed: [0] })], 0, noRepeat))).toEqual(['press:confirm'])
  t.update([pad()], 16, noRepeat)
  t.setConfirm('east')
  expect(names(t.update([pad({ pressed: [0] })], 32, noRepeat))).toEqual(['press:back'])
  t.update([pad()], 48, noRepeat)
  expect(names(t.update([pad({ pressed: [1] })], 64, noRepeat))).toEqual(['press:confirm'])
})

test('swapping confirm while held does not fire under the other name', () => {
  const t = new PadTracker()
  t.update([pad({ pressed: [0] })], 0, noRepeat)
  t.setConfirm('east')
  expect(names(t.update([pad({ pressed: [0] })], 16, noRepeat))).toEqual([])
  expect(names(t.update([pad()], 32, noRepeat))).toEqual([])
})

test('home, L3 and R3 are not used', () => {
  const t = new PadTracker()
  expect(names(t.update([pad({ pressed: [10, 11, 16] })], 0, noRepeat))).toEqual([])
})

test('right stick: dead zone and speed curve', () => {
  expect(scrollSpeed(0.2)).toBe(0)
  expect(scrollSpeed(1)).toBe(2000)
  expect(scrollSpeed(-1)).toBe(-2000)
  expect(Math.round(scrollSpeed(0.625))).toBe(500)
  expect(rightStick([pad({ axes: [0, 0, 0.1, 0.2] })])).toEqual({ x: 0, y: 0 })
  expect(rightStick([pad({ index: 0, axes: [0, 0, 0, 0.5] }), pad({ index: 1, axes: [0, 0, 0, -0.9] })])).toEqual({ x: 0, y: -0.9 })
})

test('every binding in every page and scene points to a defined action', () => {
  for (const [page, scenes] of Object.entries(GAMEPAD_MAP)) {
    for (const [scene, table] of Object.entries(scenes)) {
      for (const [button, binding] of Object.entries(table ?? {})) {
        expect(PAD_BUTTONS, `${page}/${scene}/${button}`).toContain(button)
        expect(GAMEPAD_ACTIONS, `${page}/${scene}/${button}`).toContain(binding!.action)
        const key = actionKey(binding!.action)
        if (key) expect(isGamepadKey(key)).toBe(true)
      }
    }
  }
})

test('mapping: spec 9.1 to 9.6 spot checks', () => {
  const a = (page: GamepadPage, scene: GamepadScene, b: PadButton) => bindingFor(page, scene, b)?.action ?? null
  expect(a('main', 'page', 'down')).toBe('move-down')
  expect(a('main', 'page', 'select')).toBe('switch-window')
  expect(a('main', 'page', 'x')).toBe('card-menu')
  expect(a('main', 'page', 'lt')).toBeNull()
  expect(a('main', 'shorts', 'down')).toBe('key:arrow-down')
  expect(a('main', 'shorts', 'left')).toBe('move-left')
  expect(a('main', 'shorts', 'confirm')).toBe('key:play-pause')
  expect(a('main', 'shorts-page', 'confirm')).toBe('confirm')
  expect(a('main', 'shorts-page', 'rb')).toBe('key:arrow-down')
  expect(a('player', 'page', 'y')).toBe('key:fullscreen')
  expect(a('player', 'page', 'rt')).toBe('key:seek-forward-10')
  expect(bindingFor('player', 'page', 'rt')?.repeat).toEqual({ delay: 400, interval: 250 })
  expect(a('player', 'fill', 'left')).toBe('key:seek-back-5')
  expect(bindingFor('player', 'fill', 'up')?.repeat).toEqual({ delay: 400, interval: 150 })
  expect(a('player', 'fill', 'menu')).toBe('menu')
  expect(a('player', 'fill', 'lb')).toBe('key:previous')
  expect(a('main', 'popup', 'x')).toBeNull()
  expect(a('main', 'client-layer', 'left')).toBe('option-prev')
  expect(a('main', 'client-layer', 'rb')).toBe('tab-next')
  expect(a('main', 'menu', 'menu')).toBe('menu')
  expect(a('browser', 'page', 'down')).toBe('scroll-down')
  expect(a('browser', 'page', 'menu')).toBeNull()
  expect(a('browser', 'page', 'lb')).toBe('browser-back')
})

test('the GamepadKey white list matches GAMEPAD_KEYS one to one', () => {
  const keys = Object.keys(GAMEPAD_KEYS)
  for (const k of keys) expect(isGamepadKey(k)).toBe(true)
  expect(isGamepadKey('toString')).toBe(false)
  expect(isGamepadKey('a')).toBe(false)
  expect(GAMEPAD_KEYS['play-pause']).toMatchObject({ keyCode: 'k', char: 'k' })
  expect(GAMEPAD_KEYS.next).toMatchObject({ keyCode: 'N', shift: true })
  expect(GAMEPAD_KEYS['seek-back-5'].char).toBeUndefined()
  // 白名单里不能有客户端自己的单字母快捷键（A、B、S、X、G），否则手柄会触发切换窗口等
  for (const spec of Object.values(GAMEPAD_KEYS)) expect(['a', 'b', 's', 'x', 'g']).not.toContain(spec.keyCode.toLowerCase())
})

test('gamepad:input payload validation', () => {
  expect(parseGamepadInput({ type: 'click', x: 10, y: 20 })).toEqual({ ok: true, input: { type: 'click', x: 10, y: 20 } })
  expect(parseGamepadInput({ type: 'click', x: Infinity, y: 0 }).ok).toBe(false)
  expect(parseGamepadInput({ type: 'hover', x: '1', y: 0 }).ok).toBe(false)
  expect(parseGamepadInput({ type: 'key', key: 'play-pause' }).ok).toBe(true)
  expect(parseGamepadInput({ type: 'key', key: 'KeyA' }).ok).toBe(false)
  expect(parseGamepadInput({ type: 'key', key: '__proto__' }).ok).toBe(false)
  expect(parseGamepadInput({ type: 'wheel', dx: 0, dy: 120 }).ok).toBe(true)
  expect(parseGamepadInput({ type: 'wheel', dx: 0, dy: 5000 }).ok).toBe(false)
  expect(parseGamepadInput({ type: 'raw', keyCode: 'a' }).ok).toBe(false)
  expect(parseGamepadInput(null).ok).toBe(false)
})

test('dev pad becomes one standard pad with clamped values', () => {
  const raw = devPadToRaw({ buttons: [1, 0, 0, 0, 0, 0, 0, 0.7], axes: [2, -0.5] })
  expect(raw.mapping).toBe('standard')
  expect(raw.buttons).toHaveLength(17)
  expect(raw.buttons[0]).toEqual({ pressed: true, value: 1 })
  expect(raw.buttons[7]).toEqual({ pressed: true, value: 0.7 })
  expect(raw.axes).toEqual([1, -0.5, 0, 0])
})

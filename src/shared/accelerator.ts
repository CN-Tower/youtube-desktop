import type { MessageKey } from './i18n'
import type { Platform } from './ipc'

/**
 * 全局快捷键的组合键（specs/2026-12-15-boss-key.md 第 9 节）：Electron accelerator 字符串的解析、校验、录制和显示。
 * 只支持"修饰键 + 一个主键"。规范写法是 Control、Alt、Shift、Super 按固定顺序再接主键，如 Control+Shift+V。
 * Super 在 macOS 上是 ⌘，在 Windows / Linux 上是 Win 键（Electron 的约定），存一种写法三端都能注册。
 */
export type Modifier = 'Control' | 'Alt' | 'Shift' | 'Super'
/** 规范顺序，和 macOS 菜单里 ⌃⌥⇧⌘ 的顺序一致 */
export const MODIFIERS: readonly Modifier[] = ['Control', 'Alt', 'Shift', 'Super']

export const DEFAULT_BOSS_KEY = 'Control+Shift+V'

const MODIFIER_ALIASES: Record<string, Modifier> = {
  control: 'Control',
  ctrl: 'Control',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
  command: 'Super',
  cmd: 'Super',
}

/** KeyboardEvent.code → accelerator 主键。按物理键位取，macOS 按住 Option 时 key 是别的字符，不能用 key */
const CODE_KEYS: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
}

const KEYS: readonly string[] = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `num${i}`),
  ...Object.values(CODE_KEYS),
]
const KEY_BY_LOWER = new Map(KEYS.map((k) => [k.toLowerCase(), k]))

/** 主键对应的 KeyboardEvent.code；Escape 不在里面，录制时用来取消 */
export function keyFromCode(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]!
  m = /^Digit([0-9])$/.exec(code)
  if (m) return m[1]!
  m = /^Numpad([0-9])$/.exec(code)
  if (m) return `num${m[1]}`
  m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code)
  if (m) return `F${m[1]}`
  return CODE_KEYS[code] ?? null
}

export interface ParsedAccelerator {
  /** 按规范顺序排列 */
  mods: Modifier[]
  /** 只有修饰键时为 null（录制中按住修饰键还没按主键） */
  key: string | null
}

/** 解析组合键，大小写和修饰键别名（Ctrl、Cmd、Option 等）都接受；格式不对返回 null */
export function parseAccelerator(s: unknown): ParsedAccelerator | null {
  if (typeof s !== 'string') return null
  const text = s.trim()
  if (!text || text.length > 64) return null
  // 主键 + 写作 Plus（不支持），所以按 + 切开后每段都是一个修饰键或主键，主键只能在最后
  const parts = text.split('+')
  const mods = new Set<Modifier>()
  let key: string | null = null
  for (const [i, raw] of parts.entries()) {
    const part = raw.trim().toLowerCase()
    const mod = MODIFIER_ALIASES[part]
    if (mod) {
      if (mods.has(mod) || key) return null
      mods.add(mod)
      continue
    }
    const k = KEY_BY_LOWER.get(part)
    if (!k || i !== parts.length - 1) return null
    key = k
  }
  return { mods: MODIFIERS.filter((m) => mods.has(m)), key }
}

function join({ mods, key }: ParsedAccelerator) {
  return [...mods, ...(key ? [key] : [])].join('+')
}

/** 规范写法；没有主键或格式不对返回 null */
export function normalizeAccelerator(s: unknown): string | null {
  const p = parseAccelerator(s)
  return p?.key ? join(p) : null
}

const norm = (list: string[]) => new Set(list.map((s) => normalizeAccelerator(s)!))
const CMD_OR_CTRL = ['Control', 'Super']

/**
 * 客户端自己的快捷键（docs 7.5、7.11、17.7、17.10）：全局快捷键注册后，客户端有焦点时也会被它截走。
 * macOS 用 ⌘、其它平台用 Ctrl 的那些两种都列上，不区分平台，设置在三端通用
 */
const APP_SHORTCUTS = norm([
  'Control+Tab',
  'Alt+Left',
  'Alt+Right',
  'Super+,',
  'Super+[',
  'Super+]',
  'Alt+Super+I',
  'Control+Shift+I',
  ...CMD_OR_CTRL.flatMap((m) =>
    ['R', '=', '-', '0', 'numadd', 'numsub', 'num0', 'Shift+=', 'Shift+-', 'Shift+numadd', 'Shift+numsub'].map((k) => `${m}+${k}`),
  ),
])

/** 只带一个 Ctrl 或 ⌘ 时不能用的主键：全选、复制、粘贴、剪切、撤销、保存、查找、打印、新建、退出、隐藏、最小化等 */
const EDIT_KEYS = new Set(['A', 'C', 'V', 'X', 'Z', 'Y', 'S', 'F', 'P', 'N', 'T', 'W', 'Q', 'H', 'M', 'O', 'L', 'Tab', 'Space'])

/** 其它常用的系统快捷键。系统独占、本来就注册不上的（如 Win+L）不必列，注册失败会单独提示 */
const SYSTEM_SHORTCUTS = norm([
  'Control+Shift+Z',
  'Super+Shift+Z',
  'Super+Shift+3',
  'Super+Shift+4',
  'Super+Shift+5',
  'Control+Super+Q',
  'Control+Super+F',
  'Control+Super+Space',
  'Control+Shift+Tab',
  'Alt+Tab',
  'Alt+Shift+Tab',
  'Alt+F4',
  'Alt+Space',
  'Control+Alt+Delete',
])

/**
 * 组合键能不能用作老板键，返回错误的词表 key。规则（boss-key 9.2）：
 * 要有主键；除 Shift 外至少还有一个修饰键（只带 Shift 会吃掉其它应用里的大写输入）；
 * 不能和客户端自己的快捷键、复制粘贴等常用快捷键重复
 */
export function bossKeyProblem(accelerator: string): MessageKey | null {
  const p = parseAccelerator(accelerator)
  if (!p?.key) return 'bossKeyErrorKey'
  if (!p.mods.some((m) => m !== 'Shift')) return 'bossKeyErrorModifier'
  const canonical = join(p)
  if (APP_SHORTCUTS.has(canonical)) return 'bossKeyErrorApp'
  const single = p.mods.length === 1 && (p.mods[0] === 'Control' || p.mods[0] === 'Super')
  if ((single && EDIT_KEYS.has(p.key)) || SYSTEM_SHORTCUTS.has(canonical)) return 'bossKeyErrorSystem'
  return null
}

/** 录制时一次按键的状态，字段和 Electron 的 before-input-event Input 一致 */
export interface KeyInput {
  code: string
  control: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export type CaptureResult =
  /** 只按了修饰键；accelerator 是已按下的修饰键，如 Control+Shift */
  | { state: 'pending'; accelerator: string }
  /** 组合键不能用，继续录制 */
  | { state: 'invalid'; accelerator: string; error: MessageKey }
  /** 录到了可用的组合键 */
  | { state: 'done'; accelerator: string }

const MODIFIER_CODE = /^(?:(?:Control|Shift|Alt|Meta|OS)(?:Left|Right)|Fn|FnLock|CapsLock)$/

/** 把一次按键换成组合键：修饰键按下 / 松开时是 pending，按下主键时是 done 或 invalid */
export function captureAccelerator(input: KeyInput): CaptureResult {
  const down: Record<Modifier, boolean> = { Control: input.control, Alt: input.alt, Shift: input.shift, Super: input.meta }
  const mods = MODIFIERS.filter((m) => down[m])
  if (MODIFIER_CODE.test(input.code)) return { state: 'pending', accelerator: mods.join('+') }
  const key = keyFromCode(input.code)
  if (!key) return { state: 'invalid', accelerator: mods.join('+'), error: 'bossKeyErrorKey' }
  const accelerator = join({ mods, key })
  const error = bossKeyProblem(accelerator)
  return error ? { state: 'invalid', accelerator, error } : { state: 'done', accelerator }
}

const MAC_MODIFIERS: Record<Modifier, string> = { Control: '⌃', Alt: '⌥', Shift: '⇧', Super: '⌘' }
const PC_MODIFIERS: Record<Modifier, string> = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Super: 'Win' }
const KEY_LABELS: Record<string, string> = {
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  numadd: 'Num+',
  numsub: 'Num-',
  nummult: 'Num*',
  numdiv: 'Num/',
  numdec: 'Num.',
}

function modifierLabel(m: Modifier, platform: Platform) {
  if (platform === 'darwin') return MAC_MODIFIERS[m]
  return m === 'Super' && platform === 'linux' ? 'Super' : PC_MODIFIERS[m]
}

function keyLabel(key: string) {
  return KEY_LABELS[key] ?? (/^num\d$/.test(key) ? `Num${key.slice(3)}` : key)
}

/**
 * 按平台显示：macOS 用符号（⌃⇧V），Windows / Linux 用 Ctrl+Shift+V。
 * 只有修饰键时（录制中）显示已按下的部分，Windows / Linux 末尾留一个 +
 */
export function displayAccelerator(accelerator: string, platform: Platform): string {
  const p = parseAccelerator(accelerator)
  if (!p) return ''
  const mods = p.mods.map((m) => modifierLabel(m, platform))
  const key = p.key ? keyLabel(p.key) : ''
  if (platform === 'darwin') return mods.join('') + key
  return p.key ? [...mods, key].join('+') : mods.map((m) => `${m}+`).join('')
}

/** 错误提示"至少要包含 {mods} 中的一个"里的修饰键 */
export function primaryModifierHint(platform: Platform): string {
  return (['Control', 'Alt', 'Super'] as const).map((m) => modifierLabel(m, platform)).join(' / ')
}

import type { Role } from './ipc'

/** B / Ctrl+Tab 的切换顺序（docs 7.11）：主界面 → 播放页 → 内置浏览器 → 主界面 */
export const SWITCH_ORDER: readonly Role[] = ['main', 'player', 'browser']

/**
 * 从 from 切到下一个打开着的页面，跳过没有打开的；只有 from 自己打开时返回 null。
 * 只开着其中两个时就是两者互相切换。
 */
export function nextWindow(from: Role, open: { player: boolean; browser: boolean }): Role | null {
  const list = SWITCH_ORDER.filter((r) => r === 'main' || r === from || open[r as 'player' | 'browser'])
  if (list.length < 2) return null
  return list[(list.indexOf(from) + 1) % list.length]!
}

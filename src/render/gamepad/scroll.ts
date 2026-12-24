/**
 * 手柄的滚动（specs/2026-12-17-gamepad.md 8.4）：把目标滚进可视区、右摇杆滚动、翻页。
 * 只滚动页面自己的容器，不发可信输入；内置浏览器的网页由主进程发滚轮（browser.ts）。
 */

/** 目标离可视区边缘的距离 */
const MARGIN = 24

function scrollable(el: Element) {
  if (el.scrollHeight <= el.clientHeight + 1) return false
  const y = getComputedStyle(el).overflowY
  return y === 'auto' || y === 'scroll' || y === 'overlay'
}

/** 最近的可滚动祖先（穿过 shadow root 往上找），没有就是整个页面 */
export function scrollParent(el: Element | null): Element {
  for (let node: Element | null = el?.parentElement ?? null; node; ) {
    if (node === document.body || node === document.documentElement) break
    if (scrollable(node)) return node
    const parent: Element | null = node.parentElement ?? ((node.parentNode as ShadowRoot | null)?.host ?? null)
    node = parent
  }
  return document.scrollingElement ?? document.documentElement
}

function viewportOf(container: Element, top: number) {
  if (container === document.scrollingElement || container === document.documentElement) return { top, bottom: innerHeight }
  const r = container.getBoundingClientRect()
  return { top: Math.max(r.top, top), bottom: Math.min(r.bottom, innerHeight) }
}

/**
 * 目标不完全在可视区里时滚动它最近的可滚动祖先，让目标离边缘 24px；目标比可视区还高时对齐上沿。
 * top 是固定 header 的下沿
 */
export function ensureVisible(el: Element, top: number) {
  const container = scrollParent(el)
  const view = viewportOf(container, top)
  const r = el.getBoundingClientRect()
  let dy = 0
  if (r.height > view.bottom - view.top - MARGIN * 2 || r.top < view.top) dy = r.top - view.top - MARGIN
  else if (r.bottom > view.bottom) dy = r.bottom - view.bottom + MARGIN
  if (Math.abs(dy) < 1) return
  container.scrollBy({ top: dy, behavior: 'smooth' })
}

/** 还能不能往 dir 方向滚动 */
export function canScroll(container: Element, dir: 1 | -1) {
  if (dir < 0) return container.scrollTop > 0
  return container.scrollTop + container.clientHeight < container.scrollHeight - 1
}

/** 往 dir 方向滚动可视区高度的 ratio（到头时滚一屏、LB / RB 翻页） */
export function scrollScreen(container: Element, dir: 1 | -1, top: number, ratio: number) {
  const view = viewportOf(container, top)
  container.scrollBy({ top: dir * (view.bottom - view.top) * ratio, behavior: 'smooth' })
}

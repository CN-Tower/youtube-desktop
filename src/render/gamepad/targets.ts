import type { NavRect } from '../../shared/spatial-nav'
import { SEL } from '../shared/selectors'
import type { Layer } from './layers'

/**
 * 候选目标（specs/2026-12-17-gamepad.md 8.2）：播放器、视频卡片是"整体目标"，它们内部的元素不再单独算；
 * 其余是通用可点元素，嵌套命中时取外层。
 */
export type TargetKind = 'player' | 'card' | 'generic'

export interface Target {
  el: Element
  kind: TargetKind
  rect: NavRect
  region: string
}

const GENERIC = [
  'a[href]',
  'button',
  'select',
  'textarea',
  'input:not([type="hidden"])',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[tabindex]:not([tabindex="-1"])',
  ...['button', 'link', 'tab', 'option', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'checkbox', 'radio', 'switch'].map((r) => `[role="${r}"]`),
].join(', ')

const HIDDEN_ANCESTOR = '[inert], [aria-hidden="true"], [hidden]'
/** 比这个比例的视口还大的通用元素（带 tabindex 的容器等）不算目标，也不挡住里面的元素 */
const HUGE = 0.5

export function rectOf(el: Element): NavRect {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

export function regionOf(el: Element): string {
  // closed shadow root 里的节点（设置 modal、手柄菜单）整个算一个区域
  if (el.getRootNode() !== document) return 'layer'
  if (el.closest(SEL.gamepadRegionHeader)) return 'header'
  if (el.closest(SEL.gamepadRegionGuide)) return 'guide'
  if (el.closest(SEL.gamepadRegionContent)) return 'content'
  return 'other'
}

function disabled(el: Element) {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true'
}

/** 有布局、不小于 8px、不是 visibility: hidden、不在 inert / aria-hidden / hidden 里 */
export function usable(el: Element) {
  if (!el.isConnected || !el.getClientRects().length) return false
  const r = el.getBoundingClientRect()
  if (r.width < 8 || r.height < 8) return false
  if (disabled(el) || el.closest(HIDDEN_ANCESTOR)) return false
  return el.checkVisibility({ visibilityProperty: true })
}

export function kindOf(el: Element): TargetKind {
  if (el.matches(SEL.gamepadPlayers)) return 'player'
  if (el.matches(SEL.gamepadCards)) return 'card'
  return 'generic'
}

interface Entry {
  el: Element
  kind: TargetKind
}

let cache: { key: string; at: number; entries: Entry[] } | null = null

/** 在一个根节点里找候选元素（不量位置）：先整体目标，再通用元素，嵌套时只留外层 */
function collect(root: ParentNode): Entry[] {
  const vw = innerWidth
  const vh = innerHeight
  // 垂直方向只看"视口上方一屏到下方两屏"：评论区、长列表的节点可能上千个（gamepad 8.2）
  const near = (el: Element) => {
    const r = el.getBoundingClientRect()
    return r.right > 0 && r.left < vw && r.bottom > -vh && r.top < vh * 3
  }
  const out: Entry[] = []
  const whole = new Set<Element>()
  for (const el of root.querySelectorAll(SEL.gamepadPlayers)) {
    if (near(el) && usable(el)) {
      out.push({ el, kind: 'player' })
      whole.add(el)
    }
  }
  for (const el of root.querySelectorAll(SEL.gamepadCards)) {
    // 嵌套命中取最外层：ytd-rich-item-renderer 里面的 yt-lockup-view-model 不再单独算
    if (el.parentElement?.closest(SEL.gamepadCards)) continue
    if (el.closest(SEL.gamepadPlayers)) continue
    if (near(el) && usable(el)) {
      out.push({ el, kind: 'card' })
      whole.add(el)
    }
  }
  const huge = vw * vh * HUGE
  const generic: Element[] = []
  for (const el of root.querySelectorAll(GENERIC)) {
    if (!near(el) || !usable(el)) continue
    const r = el.getBoundingClientRect()
    if (r.width * r.height > huge) continue
    generic.push(el)
  }
  const accepted = new Set(generic)
  for (const el of generic) {
    // 在整体目标里面，或者外层还有一个通用候选：不算
    let skip = false
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (whole.has(p) || accepted.has(p)) {
        skip = true
        break
      }
    }
    if (!skip) out.push({ el, kind: 'generic' })
  }
  return out
}

/**
 * 当前层里的候选目标。找元素的结果缓存 200ms（按住方向键重复时不用每次都扫描），位置每次重新量：
 * 平滑滚动期间元素一直在动，用旧的矩形会选错
 */
export function scan(layer: Layer, now = performance.now()): Target[] {
  if (!cache || cache.key !== layer.key || now - cache.at > 200) {
    cache = { key: layer.key, at: now, entries: layer.roots.flatMap((r) => collect(r)) }
  }
  const vw = innerWidth
  const vh = innerHeight
  const out: Target[] = []
  for (const e of cache.entries) {
    if (!e.el.isConnected) continue
    const rect = rectOf(e.el)
    if (rect.w < 8 || rect.h < 8) continue
    if (rect.x + rect.w <= 0 || rect.x >= vw || rect.y + rect.h <= -vh || rect.y >= vh * 3) continue
    out.push({ el: e.el, kind: e.kind, rect, region: regionOf(e.el) })
  }
  return out
}

/** 内容变了（站内跳转、滚动加载、层打开关闭）后立即重新扫描 */
export function invalidateTargets() {
  cache = null
}

/** el 是不是某个整体目标或通用目标；不是时返回包含它的候选（例如搜索框的 input 就是它自己） */
export function targetFor(el: Element, targets: readonly Target[]): Target | null {
  return targets.find((t) => t.el === el) ?? targets.find((t) => t.el.contains(el)) ?? null
}

/** 目标是否在可视区里（上沿是固定 header 的下沿） */
export function inView(rect: NavRect, top: number) {
  return rect.y + rect.h > top && rect.y < innerHeight && rect.x + rect.w > 0 && rect.x < innerWidth
}

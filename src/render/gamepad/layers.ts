import { SEL } from '../shared/selectors'

/**
 * 导航层（specs/2026-12-17-gamepad.md 8.1）：焦点只在最上面打开着的一层里移动，从上到下是
 * 手柄菜单 → 客户端弹层（设置 modal 等）→ YouTube 弹层（菜单、对话框）→ 页面。
 */
export interface ClientLayer {
  /** closed shadow root：document 查不到里面的节点，modal 自己把根节点交出来。首次打开前可能还没有 */
  root(): ShadowRoot | null
  isOpen(): boolean
  /** 返回键：关闭这一层 */
  close(): void
  /** LB / RB：切到上一个 / 下一个分组，返回新分组的标签按钮（焦点移到它上面） */
  switchTab?(dir: 1 | -1): Element | null
  /** 打开后第一次方向键选中的目标（设置 modal：当前分组的标签按钮） */
  initial?(): Element | null
}

export type Layer =
  | { kind: 'menu'; key: 'menu'; roots: ParentNode[] }
  | { kind: 'client'; key: string; roots: ParentNode[]; layer: ClientLayer }
  | { kind: 'popup'; key: 'popup'; roots: Element[] }
  | { kind: 'page'; key: 'page'; roots: ParentNode[] }

const clients: ClientLayer[] = []
let menu: { root: ShadowRoot; isOpen(): boolean } | null = null

/** 客户端弹层（设置 modal、下载管理）创建时登记，打开期间是一个导航层 */
export function registerLayer(layer: ClientLayer) {
  clients.push(layer)
}

/** 手柄菜单（menu.ts）登记自己，它永远在最上面 */
export function setMenuLayer(m: { root: ShadowRoot; isOpen(): boolean }) {
  menu = m
}

function shown(el: Element) {
  if (!el.getClientRects().length) return false
  if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false
  const r = el.getBoundingClientRect()
  if (r.width < 8 || r.height < 8) return false
  return el.checkVisibility({ visibilityProperty: true })
}

/** 可见的 YouTube 弹层；嵌套命中时只保留外层 */
export function visiblePopups(): Element[] {
  const list = [...document.querySelectorAll(SEL.gamepadPopups)].filter(shown)
  return list.filter((el) => !list.some((other) => other !== el && other.contains(el)))
}

export function topLayer(): Layer {
  if (menu?.isOpen()) return { kind: 'menu', key: 'menu', roots: [menu.root] }
  // 后打开的在上面：从后往前找
  for (let i = clients.length - 1; i >= 0; i--) {
    const c = clients[i]!
    const root = c.root()
    if (root && c.isOpen()) return { kind: 'client', key: `client:${i}`, roots: [root], layer: c }
  }
  const popups = visiblePopups()
  if (popups.length) return { kind: 'popup', key: 'popup', roots: popups }
  return { kind: 'page', key: 'page', roots: [document] }
}

/** el 是否在这一层里（closed shadow root 里的节点要用 root.contains 判断） */
export function inLayer(layer: Layer, el: Element) {
  if (!el.isConnected) return false
  return layer.roots.some((r) => (r as Node).contains(el))
}

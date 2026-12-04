/**
 * DOM 工具。YouTube 的 CSP 带 require-trusted-types-for 'script'，innerHTML / DOMParser 会被拦截，
 * 所有节点都用 createElement / createElementNS 创建（docs 3 第 2 条）。
 */
const SVG_NS = 'http://www.w3.org/2000/svg'

type Attrs = Record<string, string | number | boolean | undefined>

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue
    if (k === 'class') el.className = String(v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue
    el.append(c)
  }
  return el
}

export function icon(d: string, size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', d)
  path.setAttribute('fill', 'currentColor')
  svg.append(path)
  return svg
}

export function iconButton(opts: { cls: string; title: string; path: string; size?: number; action?: string }) {
  const btn = h('button', { class: opts.cls, type: 'button', title: opts.title, 'aria-label': opts.title })
  if (opts.action) btn.dataset.action = opts.action
  btn.append(icon(opts.path, opts.size))
  return btn
}

export function onReady(fn: () => void) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true })
  else fn()
}

/** 焦点在输入框、文本域、contenteditable（评论框）时不处理快捷键 */
export function isEditable(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

const pendingClasses = new Map<string, boolean>()
let waitingForRoot = false

/**
 * 切换 <html> 上的类名。Electron 45 的 preload 顶层执行时 document.documentElement 还是 null，
 * 先记下来，<html> 一出现就补上（MutationObserver 回调在微任务里执行，早于首帧渲染）。
 */
export function htmlClass(name: string, on: boolean) {
  const root = document.documentElement
  if (root) {
    root.classList.toggle(name, on)
    return
  }
  pendingClasses.set(name, on)
  if (waitingForRoot) return
  waitingForRoot = true
  const mo = new MutationObserver(() => {
    const el = document.documentElement
    if (!el) return
    mo.disconnect()
    waitingForRoot = false
    for (const [n, v] of pendingClasses) el.classList.toggle(n, v)
    pendingClasses.clear()
  })
  mo.observe(document, { childList: true })
}

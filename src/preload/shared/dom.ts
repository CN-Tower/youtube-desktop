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

const rootCallbacks: (() => void)[] = []

/**
 * <html> 出现后执行。Electron 45 的 preload 顶层执行时 document.documentElement 还是 null，
 * 用 MutationObserver 等 <html> 插入（回调在微任务里执行，早于首帧渲染，也早于 <head> 里的脚本）。
 */
export function whenRoot(fn: () => void) {
  if (document.documentElement) {
    fn()
    return
  }
  rootCallbacks.push(fn)
  if (rootCallbacks.length > 1) return
  const mo = new MutationObserver(() => {
    if (!document.documentElement) return
    mo.disconnect()
    for (const cb of rootCallbacks.splice(0)) cb()
  })
  mo.observe(document, { childList: true })
}

/** 切换 <html> 上的类名，<html> 还没有时等它出现 */
export function htmlClass(name: string, on: boolean) {
  whenRoot(() => document.documentElement.classList.toggle(name, on))
}

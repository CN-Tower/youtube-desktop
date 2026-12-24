import type { GamepadConfirm } from '../../shared/gamepad'
import { h, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import css from '../shared/css/gamepad.css?inline'
import { setMenuLayer } from './layers'

/**
 * 手柄菜单（specs/2026-12-17-gamepad.md 第 11 节）：菜单键打开，画在页面中央，挂在 closed Shadow DOM 里，
 * 是最上面的导航层。菜单项由页面的 profile 提供，执行时直接调用（自己的按钮，不需要可信点击）
 */
export interface MenuItem {
  label: string
  run(): void
  /** 执行后不关闭菜单：音量、倍速，方便连续调整 */
  keep?: boolean
}

/** 一行一个项；带 label 的是"音量 − +"这种行内两个按钮的行；没有 label 的多个项平分一行 */
export interface MenuRow {
  label?: string
  items: MenuItem[]
}

export interface GamepadMenu {
  open(rows: MenuRow[], confirm: GamepadConfirm): void
  close(): void
  isOpen(): boolean
  /** 第一项 */
  first(): Element | null
  /** 执行焦点所在的菜单项，不是菜单项时返回 false */
  activate(el: Element): boolean
  onClose(fn: () => void): void
}

export function createMenu(): GamepadMenu {
  const host = document.createElement('div')
  host.id = 'ytdc-gamepad-menu-host'
  // 宿主本身不占位置；在设置 modal（2147482500）之上、焦点框之下
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483500;display:none;'
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  root.adoptedStyleSheets = [sheet]
  const items = new WeakMap<Element, MenuItem>()
  const closers: (() => void)[] = []
  let opened = false

  // 主题跟随页面的 html[dark]（内置浏览器壳页没有菜单，这里只有 YouTube 页面和本地启动页）
  const syncTheme = () => host.setAttribute('data-theme', document.documentElement.hasAttribute('dark') ? 'dark' : 'light')
  whenRoot(() => {
    new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] })
    syncTheme()
  })

  const close = () => {
    if (!opened) return
    opened = false
    host.style.display = 'none'
    root.replaceChildren()
    for (const fn of closers) fn()
  }

  const button = (item: MenuItem) => {
    const b = h('button', { class: 'ytdc-gp-item', type: 'button' }, item.label)
    items.set(b, item)
    // 鼠标也能点
    b.addEventListener('click', (e) => {
      e.stopPropagation()
      run(b)
    })
    return b
  }

  const run = (el: Element) => {
    const item = items.get(el)
    if (!item) return false
    if (!item.keep) close()
    item.run()
    return true
  }

  setMenuLayer({ root, isOpen: () => opened })

  return {
    open(rows, confirm) {
      const list = rows.filter((r) => r.items.length)
      const content = list.map((row) => {
        if (row.label) return h('div', { class: 'ytdc-gp-row ytdc-gp-pair' }, h('span', { class: 'ytdc-gp-label' }, row.label), ...row.items.map(button))
        return h('div', { class: `ytdc-gp-row${row.items.length > 1 ? ' ytdc-gp-multi' : ''}` }, ...row.items.map(button))
      })
      // 按键提示随确认键位置对调，PlayStation、Switch 手柄也显示 Xbox 的标注（gamepad 11）
      const [ok, back] = confirm === 'south' ? ['A', 'B'] : ['B', 'A']
      const hint = (badge: string, text: string) => h('span', { class: 'ytdc-gp-hint' }, h('span', { class: 'ytdc-gp-badge' }, badge), text)
      const menu = h(
        'div',
        { class: 'ytdc-gp-menu', role: 'dialog', 'aria-label': t('gamepadMenuTitle') },
        h('h2', { class: 'ytdc-gp-title' }, t('gamepadMenuTitle')),
        ...content,
        h('div', { class: 'ytdc-gp-hints' }, hint(ok, t('gamepadHintConfirm')), hint(back, t('gamepadHintBack')), hint('≡', t('gamepadHintClose'))),
      )
      const mask = h('div', { class: 'ytdc-gp-mask' }, menu)
      mask.addEventListener('mousedown', (e) => {
        if (e.target === mask) close()
      })
      root.replaceChildren(mask)
      if (!host.isConnected) document.documentElement.append(host)
      syncTheme()
      host.style.display = 'block'
      opened = true
    },
    close,
    isOpen: () => opened,
    first: () => root.querySelector('.ytdc-gp-item'),
    activate: run,
    onClose(fn) {
      closers.push(fn)
    },
  }
}

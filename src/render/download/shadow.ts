import { createApp, type Component } from 'vue'
import { watchTheme } from '../shared/theme'

export interface ShadowApp {
  host: HTMLDivElement
  root: ShadowRoot
  unmount(): void
}

/**
 * 把一个 Vue 应用挂在 closed Shadow DOM 里（和设置 modal 的挂载方式相同，src/render/settings/mount.ts）：
 * 页面脚本拿不到内部节点，YouTube 的样式也影响不到。样式放进 adoptedStyleSheets，主题跟随 html[dark]。
 * YouTube 的 CSP 要求 Trusted Types，Vue 会自建 Trusted Types 策略，不用 innerHTML。
 */
export function mountShadow(opts: {
  id: string
  css: string[]
  component: Component
  props?: Record<string, unknown>
  /** 宿主元素的样式（定位等） */
  hostStyle?: string
  /** 宿主元素作为 popover（顶层渲染、点外部关闭） */
  popover?: boolean
  parent?: () => Element
}): ShadowApp {
  const host = document.createElement('div')
  host.id = opts.id
  if (opts.hostStyle) host.style.cssText = opts.hostStyle
  if (opts.popover) host.setAttribute('popover', 'auto')
  const root = host.attachShadow({ mode: 'closed' })
  root.adoptedStyleSheets = opts.css.map((text) => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(text)
    return sheet
  })
  watchTheme((theme) => host.setAttribute('data-theme', theme))
  const mountPoint = document.createElement('div')
  mountPoint.className = 'ytdc-root'
  root.append(mountPoint)
  const app = createApp(opts.component, opts.props)
  app.mount(mountPoint)
  ;(opts.parent?.() ?? document.body ?? document.documentElement).append(host)
  return {
    host,
    root,
    unmount() {
      app.unmount()
      host.remove()
    },
  }
}

/**
 * 弹层里的按键不交给 YouTube（k 暂停、方向键快进、/ 聚焦搜索等）：shadow DOM 里的事件冒泡到宿主时停下。
 * Esc 由弹层自己处理（popover 的 light dismiss）
 */
export function isolateKeys(host: HTMLElement) {
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    host.addEventListener(type, (e) => {
      if ((e as KeyboardEvent).key !== 'Escape') e.stopPropagation()
    })
  }
}

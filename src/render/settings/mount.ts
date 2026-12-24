import { createApp, ref, type App as VueApp } from 'vue'
import { htmlClass } from '../shared/dom'
import { registerLayer } from '../gamepad/layers'
import { jsb } from '../shared/jsb'
import { currentTheme, watchTheme } from '../shared/theme'
import type { ProxyMode } from '../../shared/settings'
import css from './settings.css?inline'
import App from './App.vue'
import { MODAL_API, type SettingsTab } from './api'

export interface SettingsModal {
  open(tab?: SettingsTab, opts?: { proxyMode?: ProxyMode }): void
  close(): void
  toggle(): void
  isOpen(): boolean
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * 设置 modal（docs 7.7）：document.body 下的挂载点 + closed Shadow DOM，页面脚本拿不到内部节点。
 * 样式以 ?inline 导入后放进 adoptedStyleSheets。首次打开时才挂载 Vue 应用。
 */
export function createSettingsModal(opts: {
  onOpenChange(open: boolean): void
  returnFocus(): HTMLElement | null
  /** B：切到播放页（docs 7.11）；modal 打开时由它处理后，主页面不再收到按键 */
  onSwitchWindow(): void
  /** G：最大化 / 退出最大化（docs 7.16），和 B 一样在非文本输入位置生效 */
  onToggleMaximize(): void
}): SettingsModal {
  let host: HTMLDivElement | null = null
  let root: ShadowRoot | null = null
  let app: VueApp | null = null
  let opened = false
  const requestedTab = ref<SettingsTab | null>(null)
  const requestedProxyMode = ref<ProxyMode | null>(null)

  const ensureHost = () => {
    if (host && host.isConnected) return
    if (!host) {
      host = document.createElement('div')
      host.id = 'ytdc-settings-host'
      // 宿主元素本身不占位置；内部遮罩 fixed 铺满
      host.style.cssText = 'position:fixed;inset:0;z-index:2147482500;display:none;'
      root = host.attachShadow({ mode: 'closed' })
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      root.adoptedStyleSheets = [sheet]
      watchTheme((t) => host?.setAttribute('data-theme', t))
    }
    // 页面加载中 <body> 可能还没解析到（YouTube 首屏 HTML 的 <head> 有几百 KB），先放在 <html> 下
    ;(document.body ?? document.documentElement).append(host)
  }

  const focusables = () => (root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)) : [])

  /** 焦点是否在文本输入位置（closed shadow root 里要用 root.activeElement 判断） */
  const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])
  const isTextEditing = () => {
    const el = root?.activeElement as HTMLElement | null
    if (!el) return false
    if (el.isContentEditable) return true
    if (el.tagName === 'TEXTAREA') return true
    if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type)
    return false
  }

  // 打开期间拦截键盘事件：不让 YouTube 快捷键（/ 聚焦搜索、k 暂停等）响应；Esc 关闭；Tab 限制在 modal 内；
  // B 在非文本输入位置仍然切换窗口，G 仍然最大化 / 退出最大化
  const onKey = (e: KeyboardEvent) => {
    if (!opened) return
    if (e.type === 'keydown' && e.key === 'Escape') {
      e.preventDefault()
      // 有打开的 popover（窗口模式切换确认）时 Esc 先关掉它，不关闭设置
      const popover = root?.querySelector<HTMLElement>(':popover-open')
      if (popover) popover.hidePopover()
      else close()
    } else if (
      e.type === 'keydown' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey &&
      /^[bg]$/i.test(e.key) &&
      !isTextEditing()
    ) {
      e.preventDefault()
      // 长按只处理一次
      if (!e.repeat && (e.key === 'g' || e.key === 'G')) opts.onToggleMaximize()
      else if (!e.repeat) opts.onSwitchWindow()
    } else if (e.type === 'keydown' && e.key === 'Tab') {
      const list = focusables()
      if (list.length) {
        const active = root?.activeElement as HTMLElement | null
        const i = active ? list.indexOf(active) : -1
        const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : i === -1 || i === list.length - 1 ? 0 : i + 1
        e.preventDefault()
        list[next]?.focus()
      }
    }
    e.stopImmediatePropagation()
  }
  // 在 preload 顶层注册（早于页面脚本），保证排在 YouTube 的捕获监听之前
  for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, onKey, true)

  function open(tab?: SettingsTab, options?: { proxyMode?: ProxyMode }) {
    if (tab) requestedTab.value = tab
    if (options?.proxyMode) requestedProxyMode.value = options.proxyMode
    if (opened) return
    ensureHost()
    if (!app && root) {
      const mountPoint = document.createElement('div')
      mountPoint.className = 'ytdc-root'
      root.append(mountPoint)
      app = createApp(App)
      app.provide(MODAL_API, { close, platform: jsb.platform.name, requestedTab, requestedProxyMode })
      app.mount(mountPoint)
    }
    host!.setAttribute('data-theme', currentTheme())
    host!.style.display = 'block'
    opened = true
    htmlClass('ytdc-modal-open', true) // 锁定页面滚动，关闭拖拽区域（docs 7.6）
    opts.onOpenChange(true)
    requestAnimationFrame(() => {
      const first = root?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0]
      first?.focus()
    })
  }

  function close() {
    if (!opened) return
    opened = false
    // popover 在顶层渲染，宿主隐藏后不一定跟着隐藏：先关掉
    root?.querySelectorAll<HTMLElement>(':popover-open').forEach((p) => p.hidePopover())
    if (host) host.style.display = 'none'
    htmlClass('ytdc-modal-open', false)
    opts.onOpenChange(false)
    opts.returnFocus()?.focus() // 关闭后焦点还给设置按钮
  }

  // 手柄导航层（gamepad 8.1、9.5）：closed shadow root 里的节点 document 查不到，把根节点交给手柄模块；
  // 返回键关闭，LB / RB 切换分组（点自己的标签按钮），初始目标是当前分组的标签按钮
  const tabs = () => (root ? Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]')) : [])
  const activeTab = () => tabs().find((el) => el.getAttribute('aria-selected') === 'true') ?? null
  registerLayer({
    root: () => root,
    isOpen: () => opened,
    close,
    initial: activeTab,
    switchTab(dir) {
      const list = tabs()
      if (!list.length) return null
      const i = Math.max(0, list.indexOf(activeTab()!))
      const next = list[(i + dir + list.length) % list.length]!
      next.click()
      return next
    },
  })

  return {
    open,
    close,
    toggle: () => (opened ? close() : open()),

    isOpen: () => opened,
  }
}

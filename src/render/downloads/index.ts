import { createApp, ref, type App as VueApp } from 'vue'
import { htmlClass } from '../shared/dom'
import { registerLayer } from '../gamepad/layers'
import { jsb } from '../shared/jsb'
import { currentTheme, watchTheme } from '../shared/theme'
import downloadCss from '../download/download.css?inline'
import App from './App.vue'
import css from './downloads.css?inline'
import { DOWNLOADS_API } from './api'

export interface DownloadsModal {
  open(focus?: string): void
  close(): void
  toggle(): void
  isOpen(): boolean
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])

/**
 * 下载管理（specs/2026-12-17-download-videos.md 10.3，2026-12-17 起改成主页面上的 modal）：和设置 modal 一样挂在 document.body 下的
 * closed Shadow DOM 里，YouTube 自己的 header 和页面保持原样，打开、关闭不导航，后退不会让 YouTube 重新加载。
 * 首次打开时才挂载 Vue 应用。打开期间拦截键盘事件，不让 YouTube 快捷键（/ 聚焦搜索、k 暂停等）响应。
 */
export function createDownloadsModal(opts: {
  onOpenChange(open: boolean): void
  returnFocus(): HTMLElement | null
  /** B：切到播放页（docs 7.11）；modal 打开时由它处理后，主页面不再收到按键 */
  onSwitchWindow(): void
  /** G：最大化 / 退出最大化（docs 7.16） */
  onToggleMaximize(): void
  /** 打开设置 modal 的"下载"分组 */
  onOpenSettings(): void
}): DownloadsModal {
  let host: HTMLDivElement | null = null
  let root: ShadowRoot | null = null
  let app: VueApp | null = null
  let opened = false
  /** 打开时要定位的任务；App 里 watch 它 */
  const focus = ref<{ id: string; at: number } | null>(null)
  let keyHandler: ((e: KeyboardEvent) => void) | null = null

  const ensureHost = () => {
    if (host && host.isConnected) return
    if (!host) {
      host = document.createElement('div')
      host.id = 'ytdc-downloads-host'
      // 设置 modal 的宿主是 2147482500；下载管理低一层，设置 modal 从下载管理里打开时盖在上面
      host.style.cssText = 'position:fixed;inset:0;z-index:2147482400;display:none;'
      root = host.attachShadow({ mode: 'closed' })
      root.adoptedStyleSheets = [downloadCss, css].map((text) => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(text)
        return sheet
      })
      watchTheme((t) => host?.setAttribute('data-theme', t))
    }
    ;(document.body ?? document.documentElement).append(host)
  }

  /** 焦点是否在 modal 里的文本输入位置（搜索框）。closed shadow root 里要用 root.activeElement 判断 */
  const isTextEditing = () => {
    const el = root?.activeElement as HTMLElement | null
    if (!el) return false
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
    return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)
  }

  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

  /**
   * 打开期间的键盘（和设置 modal 一样在 window 的捕获阶段拦下，不交给 YouTube 的快捷键）：
   * B / G 在非文本输入位置仍然切换窗口、最大化；Tab 限制在 modal 内；Esc、"/"、卡片上的 Enter / Delete 交给 App。
   * 不 preventDefault 的按键照常生效（输入框打字、按钮上的 Enter / 空格）
   */
  const onKey = (e: KeyboardEvent) => {
    if (!opened) return
    if (e.type === 'keydown') {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && /^[bg]$/i.test(e.key) && !isTextEditing()) {
        e.preventDefault()
        if (!e.repeat && (e.key === 'g' || e.key === 'G')) opts.onToggleMaximize()
        else if (!e.repeat) opts.onSwitchWindow()
      } else if (e.key === 'Tab') {
        const list = root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null) : []
        if (list.length) {
          const active = root?.activeElement as HTMLElement | null
          const i = active ? list.indexOf(active) : -1
          const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : i === -1 || i === list.length - 1 ? 0 : i + 1
          e.preventDefault()
          list[next]?.focus()
        }
      } else keyHandler?.(e)
    }
    e.stopImmediatePropagation()
  }
  // 在 preload 顶层注册（早于页面脚本），保证排在 YouTube 的捕获监听之前
  for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, onKey, true)

  function open(focusId?: string) {
    if (focusId) focus.value = { id: focusId, at: Date.now() }
    if (opened) return
    ensureHost()
    if (!app && root) {
      const mountPoint = document.createElement('div')
      mountPoint.className = 'ytdc-root'
      root.append(mountPoint)
      app = createApp(App)
      app.provide(DOWNLOADS_API, {
        close,
        focus,
        isOpen: () => opened,
        setKeyHandler: (fn) => (keyHandler = fn),
        openSettings: () => {
          close()
          opts.onOpenSettings()
        },
      })
      app.mount(mountPoint)
    }
    host!.setAttribute('data-theme', currentTheme())
    host!.style.display = 'block'
    opened = true
    htmlClass('ytdc-modal-open', true) // 锁定页面滚动，关闭拖拽区域（docs 7.6）
    opts.onOpenChange(true)
    jsb.send('download:visible', true)
    requestAnimationFrame(() => root?.querySelector<HTMLElement>('[data-autofocus]')?.focus())
  }

  function close() {
    if (!opened) return
    opened = false
    if (host) host.style.display = 'none'
    // 设置 modal 还开着时页面仍然锁定
    if (!document.getElementById('ytdc-settings-host') || document.getElementById('ytdc-settings-host')!.style.display === 'none') {
      htmlClass('ytdc-modal-open', false)
    }
    opts.onOpenChange(false)
    jsb.send('download:visible', false)
    opts.returnFocus()?.focus()
  }

  // 手柄导航层（gamepad 8.1）：和设置 modal 一样把 closed shadow root 交给手柄模块，返回键关闭
  registerLayer({
    root: () => root,
    isOpen: () => opened,
    close,
    initial: () => root?.querySelector('[data-autofocus]') ?? null,
  })

  return {
    open,
    close,
    toggle: () => (opened ? close() : open()),
    isOpen: () => opened,
  }
}

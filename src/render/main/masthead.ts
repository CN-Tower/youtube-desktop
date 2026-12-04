import type { NavState } from '../../shared/ipc'
import { h, icon, iconButton, onReady, whenRoot } from '../shared/dom'
import { t, type MessageKey } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb, logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'
import type { Theme } from '../shared/theme'

type NavAction = 'back' | 'forward' | 'reload' | 'settings' | 'theme'

const NAV_BUTTONS: { id: NavAction; title: MessageKey; path: string }[] = [
  { id: 'back', title: 'back', path: ICONS.back },
  { id: 'forward', title: 'forward', path: ICONS.forward },
  { id: 'reload', title: 'reload', path: ICONS.reload },
  { id: 'settings', title: 'clientSettings', path: ICONS.settings },
  { id: 'theme', title: 'switchToDarkTheme', path: ICONS.moon },
]

export interface NavBar {
  /** 设置按钮的按下态 */
  setSettingsPressed(pressed: boolean): void
  /** 主题按钮的图标和提示随当前主题更新 */
  setTheme(theme: Theme): void
  settingsButton(): HTMLButtonElement
}

/**
 * 后退、前进、刷新、设置四个按钮（docs 7.5）。
 *
 * preload 顶层创建，`<html>` 一出现就放进浮动 header（#ytdc-header，位置与正式 header 里的按钮组相同），
 * 页面加载中、本地页面（启动页、网络错误提示页）、没有 masthead 的页面上按钮也一直可用。
 * dock 为 true 时（YouTube 页面）等 logo 出现后挪进 masthead，YouTube 重新渲染 masthead 后重挂载（docs 7.2 第 4、5 步）。
 */
export function initNav(opts: { onSettings(): void; onTheme(): void; dock: boolean }): NavBar {
  const buttons = new Map<NavAction, HTMLButtonElement>()
  const nav = h('div', { id: 'ytdc-nav', role: 'toolbar', 'aria-label': t('clientNavigation') })
  for (const def of NAV_BUTTONS) {
    const btn = iconButton({ cls: 'ytdc-nav-btn', title: t(def.title), path: def.path, action: def.id })
    btn.addEventListener('click', (e) => {
      e.stopPropagation() // 不让 YouTube 的 masthead 处理这次点击
      e.preventDefault()
      if (def.id === 'settings') opts.onSettings()
      else if (def.id === 'theme') opts.onTheme()
      else jsb.send(`nav:${def.id}`)
    })
    buttons.set(def.id, btn)
    nav.append(btn)
  }
  // 双击按钮不触发标题栏双击
  nav.addEventListener('dblclick', (e) => e.stopPropagation())

  // preload 执行时页面正在加载；之后以主进程推送的状态为准
  let state: NavState = { canGoBack: false, canGoForward: false, loading: true }
  const applyState = () => {
    buttons.get('back')!.disabled = !state.canGoBack
    buttons.get('forward')!.disabled = !state.canGoForward
    buttons.get('reload')!.classList.toggle('ytdc-loading', state.loading)
  }
  applyState()
  jsb.on('nav:state', (s) => {
    state = s
    applyState()
  })

  /**
   * 浮动 header：按钮组在正式 header 中的位置（main.css）。本地页面上它是 56px 拖拽区域；
   * YouTube 页面上只是覆盖层（不拦截点击、不作拖拽区域，拖拽由骨架或正式 masthead 提供），
   * 选择器失效、按钮挪不进 masthead 时也不会挡住搜索框等控件。
   */
  const header = h('div', { id: 'ytdc-header', class: opts.dock ? 'ytdc-header-overlay' : undefined })

  let observed: Element | null = null
  const startObserver = new MutationObserver(() => ensure())

  /** logo 在就把按钮组放到 logo 之后；没有 logo 且按钮不在页面上时放回浮动 header */
  function ensure(): boolean {
    const logo = opts.dock ? document.querySelector(SEL.logo) : null
    if (logo) {
      if (logo.nextElementSibling !== nav) logo.after(nav)
      header.remove()
      const start = logo.parentElement
      if (start && start !== observed) {
        startObserver.disconnect()
        startObserver.observe(start, { childList: true }) // 只监听 #start 的子节点，不对整个文档做 subtree 监听
        observed = start
      }
      return true
    }
    // 按钮还在 masthead 里（logo 正在重新渲染）就不动，避免来回跳
    if (!nav.isConnected || nav.parentElement === header) {
      if (nav.parentElement !== header) header.append(nav)
      if (!header.isConnected) document.documentElement?.append(header)
    }
    return false
  }

  whenRoot(() => ensure())
  if (opts.dock) {
    // 等待 logo 出现：每 100ms 检查一次，DOMContentLoaded 15s 后还没有就打日志，之后靠 2s 一次的兜底检查
    let docked = false
    const fast = setInterval(() => {
      if (ensure()) {
        docked = true
        clearInterval(fast)
      }
    }, 100)
    onReady(() =>
      setTimeout(() => {
        if (docked) return
        clearInterval(fast)
        logToMain('warn', `selector not found: ${SEL.logo}`)
      }, 15000),
    )
    setInterval(ensure, 2000)
    document.addEventListener('yt-navigate-finish', () => ensure())
  }

  return {
    setSettingsPressed(pressed) {
      const btn = buttons.get('settings')!
      btn.classList.toggle('ytdc-pressed', pressed)
      btn.setAttribute('aria-pressed', String(pressed))
    },
    setTheme(theme) {
      const btn = buttons.get('theme')!
      const toLight = theme === 'dark'
      btn.replaceChildren(icon(toLight ? ICONS.sun : ICONS.moon))
      const title = t(toLight ? 'switchToLightTheme' : 'switchToDarkTheme')
      btn.title = title
      btn.setAttribute('aria-label', title)
    },
    settingsButton: () => buttons.get('settings')!,
  }
}

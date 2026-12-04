import type { NavState } from '../../shared/ipc'
import { h, iconButton } from '../shared/dom'
import { ICONS } from '../shared/icons'
import { logToMain, on, send } from '../shared/ipc'
import { SEL } from '../shared/selectors'

type NavAction = 'back' | 'forward' | 'reload' | 'settings'

const NAV_BUTTONS: { id: NavAction; title: string; path: string }[] = [
  { id: 'back', title: '后退', path: ICONS.back },
  { id: 'forward', title: '前进', path: ICONS.forward },
  { id: 'reload', title: '刷新', path: ICONS.reload },
  { id: 'settings', title: '客户端设置', path: ICONS.settings },
]

export interface MastheadApi {
  /** 设置按钮的按下态 */
  setSettingsPressed(pressed: boolean): void
  settingsButton(): HTMLButtonElement | null
}

/**
 * logo 右侧的后退、前进、刷新、设置四个按钮（docs 7.5），以及 YouTube 重新渲染 masthead 后的重挂载（docs 7.2 第 5 步）。
 */
export function initMasthead(onSettings: () => void): MastheadApi {
  const buttons = new Map<NavAction, HTMLButtonElement>()
  const nav = h('div', { id: 'ytdc-nav', role: 'toolbar', 'aria-label': '客户端导航' })
  for (const def of NAV_BUTTONS) {
    const btn = iconButton({ cls: 'ytdc-nav-btn', title: def.title, path: def.path, action: def.id })
    btn.addEventListener('click', (e) => {
      e.stopPropagation() // 不让 YouTube 的 masthead 处理这次点击
      e.preventDefault()
      if (def.id === 'settings') onSettings()
      else send(`nav:${def.id}`)
    })
    buttons.set(def.id, btn)
    nav.append(btn)
  }
  // 双击按钮不触发标题栏双击
  nav.addEventListener('dblclick', (e) => e.stopPropagation())

  let state: NavState = { canGoBack: false, canGoForward: false, loading: false }
  const applyState = () => {
    buttons.get('back')!.disabled = !state.canGoBack
    buttons.get('forward')!.disabled = !state.canGoForward
    const reload = buttons.get('reload')!
    reload.classList.toggle('ytdc-loading', state.loading)
  }
  applyState()
  on('nav:state', (s) => {
    state = s
    applyState()
  })

  let observed: Element | null = null
  const startObserver = new MutationObserver(() => ensure())

  /** 检查按钮组是否还在 logo 之后，不在就重新插入 */
  function ensure(): boolean {
    const logo = document.querySelector(SEL.logo)
    if (!logo) return false
    if (logo.nextElementSibling !== nav) logo.after(nav)
    const start = logo.parentElement
    if (start && start !== observed) {
      startObserver.disconnect()
      startObserver.observe(start, { childList: true }) // 只监听 #start 的子节点，不对整个文档做 subtree 监听
      observed = start
    }
    return true
  }

  // 首次等待 logo 出现：前 15s 每 100ms 检查一次，之后靠 2s 一次的兜底检查
  const started = Date.now()
  const fast = setInterval(() => {
    if (ensure()) clearInterval(fast)
    else if (Date.now() - started > 15000) {
      clearInterval(fast)
      logToMain('warn', `selector not found: ${SEL.logo}`)
    }
  }, 100)
  setInterval(ensure, 2000)
  document.addEventListener('yt-navigate-finish', () => ensure())

  return {
    setSettingsPressed(pressed) {
      const btn = buttons.get('settings')!
      btn.classList.toggle('ytdc-pressed', pressed)
      btn.setAttribute('aria-pressed', String(pressed))
    },
    settingsButton: () => buttons.get('settings') ?? null,
  }
}

import type { GamepadKey } from '../../shared/gamepad'
import { isEditable } from '../shared/dom'
import { t } from '../shared/i18n'
import { jsb, logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'
import type { GamepadController, GamepadProfile, Target } from '.'

/**
 * 主界面（specs/2026-12-17-gamepad.md 9.2、9.3、9.7）：X 打开卡片的"更多操作"，Y 聚焦搜索框，LB / RB 翻页；
 * Shorts 留在主界面播放，焦点默认在 Shorts 视频上。也用在启动页 / 网络错误页上（只有 header 和按钮）
 */
export function mainProfile(opts: { openSettings(): void }): GamepadProfile {
  let canGoBack = false
  let playerOpened = false
  let browserOpened = false
  jsb.on('nav:state', (s) => (canGoBack = !!s?.canGoBack))
  jsb.on('player:main-state', (s) => (playerOpened = !!s?.opened))
  jsb.on('browser:main-state', (s) => (browserOpened = !!s?.opened))

  const onShorts = () => location.pathname.startsWith('/shorts/')
  const shortsPlayer = () => document.querySelector(SEL.shortsPlayer)

  const search = (ctl: GamepadController) => {
    const input = document.querySelector<HTMLInputElement>(SEL.gamepadSearch)
    if (!input) return logToMain('warn', '[gamepad] 搜索框选择器没有命中')
    input.focus()
    ctl.focus(input)
  }

  /** 卡片的⋮按钮：要悬停才出现时，先发一次 hover 到卡片中心，等两帧再量位置（gamepad 9.2） */
  const cardMenu = (ctl: GamepadController) => {
    const card = ctl.target()
    if (!card || !card.matches(SEL.gamepadCards)) return
    const find = () => {
      for (const b of card.querySelectorAll(SEL.gamepadCardMenu)) {
        const r = b.getBoundingClientRect()
        if (r.width >= 8 && r.height >= 8 && b.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return b
      }
      return null
    }
    const click = (b: Element) => {
      const p = ctl.center(b)
      ctl.click(p.x, p.y)
    }
    const btn = find()
    if (btn) return click(btn)
    const c = ctl.center(card)
    ctl.hover(c.x, c.y)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const later = find()
        if (later) click(later)
        else logToMain('warn', '[gamepad] 卡片的更多操作按钮没有命中')
      }),
    )
  }

  let warnedCards = false

  return {
    page: 'main',
    scene(target) {
      if (!onShorts()) return 'page'
      return target && target.matches(SEL.shortsPlayer) ? 'shorts' : 'shorts-page'
    },
    visibleTop() {
      const header = document.querySelector(SEL.mastheadContainer) ?? document.getElementById('ytdc-header')
      const r = header?.getBoundingClientRect()
      return r && r.height > 0 ? Math.max(0, r.bottom) : 0
    },
    initial(targets: readonly Target[]) {
      if (onShorts()) {
        const p = shortsPlayer()
        const hit = p && targets.find((x) => x.el === p)
        if (hit) return hit
      }
      // 首页有视频链接、卡片却一个都没命中：YouTube 改了卡片的 DOM（gamepad 18）
      if (!warnedCards && location.pathname === '/' && !targets.some((x) => x.kind === 'card') && document.querySelector('ytd-page-manager a[href^="/watch"]')) {
        warnedCards = true
        logToMain('warn', '[gamepad] 卡片选择器没有命中')
      }
      return null
    },
    beforeKey(key: GamepadKey) {
      // Shorts 的 ↑ / ↓ 由页面级的快捷键处理：DOM 焦点在按钮、滑块上时可能被它们吃掉（gamepad 3.2 第 7 项，M0 确认）
      if (key === 'arrow-up' || key === 'arrow-down') {
        const a = document.activeElement
        if (a instanceof HTMLElement && a !== document.body) a.blur()
      }
    },
    action(action, ctl) {
      if (action === 'card-menu') {
        cardMenu(ctl)
        return true
      }
      if (action === 'search') {
        search(ctl)
        return true
      }
      return false
    },
    back() {
      // 层都关了：输入框失焦 → 后退 → 无动作（gamepad 9.7）
      const a = document.activeElement
      if (a instanceof HTMLElement && isEditable(a)) return a.blur()
      if (canGoBack) jsb.send('nav:back')
    },
    menuRows(ctl) {
      return [
        {
          items: [
            { label: t('back'), run: () => jsb.send('nav:back') },
            { label: t('forward'), run: () => jsb.send('nav:forward') },
            { label: t('reload'), run: () => jsb.send('nav:reload') },
          ],
        },
        { items: playerOpened ? [{ label: t('openPlayerPage'), run: () => jsb.send('player:open-page') }] : [] },
        { items: browserOpened ? [{ label: t('openBrowser'), run: () => jsb.send('browser:open-page') }] : [] },
        { items: document.querySelector(SEL.gamepadSearch) ? [{ label: t('gamepadMenuSearch'), run: () => search(ctl) }] : [] },
        { items: [{ label: t('gamepadMenuMaximize'), run: () => jsb.send('window:toggle-maximize') }] },
        { items: [{ label: t('gamepadMenuSettings'), run: () => opts.openSettings() }] },
      ]
    },
  }
}

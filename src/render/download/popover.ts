import type { Component } from 'vue'
import { mountShadow, isolateKeys, type ShadowApp } from './shadow'
import baseCss from './download.css?inline'
import popoverCss from './popover.css?inline'

/**
 * 按钮下方的弹层（画质弹层、下载列表）：宿主元素是 popover="auto"，渲染在顶层，盖在 YouTube 页面和客户端 header 上面，
 * 点其它位置或 Esc 关闭（light dismiss）。位置按按钮的矩形算好，右边缘和按钮对齐。
 */
export function createAnchoredPopover(opts: { id: string; button: HTMLElement; component: Component; props: () => Record<string, unknown> }) {
  let app: ShadowApp | null = null
  /** light dismiss 在按钮的 pointerdown 时就关掉了弹层，紧接着的 click 不应该再打开 */
  let closedAt = 0

  const place = () => {
    if (!app) return
    const r = opts.button.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - r.right)
    app.host.style.top = `${Math.round(r.bottom + 6)}px`
    app.host.style.right = `${Math.round(right)}px`
  }

  function close() {
    if (app?.host.matches(':popover-open')) app.host.hidePopover()
  }

  function open() {
    if (app) return
    app = mountShadow({
      id: opts.id,
      css: [baseCss, popoverCss],
      component: opts.component,
      props: { ...opts.props(), onClose: close },
      popover: true,
      // popover 的默认样式带边框、内边距、背景和居中，这里全部去掉，由内部的 .pop 画面板
      hostStyle: 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;color-scheme:normal;',
      parent: () => document.body ?? document.documentElement,
    })
    isolateKeys(app.host)
    // 弹层里的点击不交给 YouTube（例如播放器的点击暂停）
    app.host.addEventListener('click', (e) => e.stopPropagation())
    app.host.addEventListener('toggle', (e) => {
      if ((e as ToggleEvent).newState !== 'closed') return
      closedAt = Date.now()
      const current = app
      app = null
      opts.button.classList.remove('ytdc-active')
      opts.button.setAttribute('aria-expanded', 'false')
      current?.unmount()
    })
    place()
    app.host.showPopover()
    opts.button.classList.add('ytdc-active')
    opts.button.setAttribute('aria-expanded', 'true')
  }

  window.addEventListener('resize', place)

  return {
    toggle() {
      if (app) return close()
      if (Date.now() - closedAt < 300) return
      open()
    },
    open,
    close,
    isOpen: () => !!app,
  }
}

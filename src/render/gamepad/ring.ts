import { whenRoot } from '../shared/dom'

/**
 * 焦点框（specs/2026-12-17-gamepad.md 8.5）：挂在 <html> 下的 fixed 定位 div，不改 DOM 焦点。
 * 显示期间每帧读一次目标的位置，目标滚动、重新布局时框跟着动。颜色跟随 html[dark]（gamepad.css）
 */
export interface Ring {
  show(el: Element): void
  hide(): void
  readonly visible: boolean
  readonly target: Element | null
}

/** 框紧贴目标外沿：外扩的距离等于边框宽度（gamepad.css），框和目标之间没有间隙 */
const OUTSET = 3

export function createRing(): Ring {
  const ring = document.createElement('div')
  ring.id = 'ytdc-gamepad-ring'
  ring.setAttribute('aria-hidden', 'true')
  whenRoot(() => document.documentElement.append(ring))
  let target: Element | null = null
  let visible = false
  let raf = 0
  let radius = 8
  let last = ''

  const frame = () => {
    raf = 0
    if (!visible || !target) return
    // YouTube 把 <html> 的子节点换掉时（整页重绘很少见）重新挂上
    if (!ring.isConnected) document.documentElement.append(ring)
    const r = target.isConnected ? target.getBoundingClientRect() : null
    const on = !!r && r.width > 0 && r.height > 0
    const key = on ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : 'off'
    if (key !== last) {
      last = key
      ring.classList.toggle('ytdc-on', on)
      if (on) {
        ring.style.transform = `translate(${Math.round(r.left - OUTSET)}px, ${Math.round(r.top - OUTSET)}px)`
        ring.style.width = `${Math.round(r.width + OUTSET * 2)}px`
        ring.style.height = `${Math.round(r.height + OUTSET * 2)}px`
      }
    }
    raf = requestAnimationFrame(frame)
  }

  return {
    show(el) {
      if (el !== target) {
        target = el
        const br = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
        radius = Math.max(8, br + OUTSET)
        ring.style.borderRadius = `${radius}px`
        last = ''
      }
      visible = true
      if (!raf) raf = requestAnimationFrame(frame)
      frame()
    },
    hide() {
      visible = false
      last = ''
      ring.classList.remove('ytdc-on')
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    },
    get visible() {
      return visible
    },
    get target() {
      return target
    },
  }
}

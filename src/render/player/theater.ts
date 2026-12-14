import { logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'

/**
 * X 键切换剧场模式（theater 4.3）：在原按键的目标上派发一个 t 键，切换交给 YouTube，行为和按 T 一致。
 * 2026-12 实测 YouTube 的快捷键不检查 isTrusted；派发在 document 上不生效，必须派发在元素上。
 * 剧场模式铺满 header 以下的窗口由 player.css 完成（theater 4.1）。
 */
export function toggleTheater(e: KeyboardEvent) {
  const el = e.target instanceof Element ? e.target : (document.activeElement ?? document.body)
  if (!el) return
  const flexy = document.querySelector(SEL.watchFlexy)
  const before = flexy?.hasAttribute('theater')
  el.dispatchEvent(
    // 大写 X（Caps Lock、Shift）也转成小写 t，和直接按 t 一致
    new KeyboardEvent('keydown', {
      key: 't',
      code: 'KeyT',
      keyCode: 84,
      which: 84,
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  )
  // 只留痕不补救：YouTube 切换是异步的，补点一次播放器按钮可能和迟到的切换叠加成"没切"
  setTimeout(() => {
    const f = document.querySelector(SEL.watchFlexy)
    // 播放器上没有剧场按钮（全屏、窄窗口等 YouTube 不提供剧场模式的状态）时 T 本来就不生效，不算改版
    const btn = document.querySelector<HTMLElement>(SEL.theaterButton)
    if (!f || f !== flexy || f.hasAttribute('hidden') || document.fullscreenElement || !btn?.offsetParent) return
    if (f.hasAttribute('theater') === before) logToMain('warn', '[theater] X 键转发的 T 键没有切换剧场模式，YouTube 快捷键可能改版')
  }, 1000)
}

import { jsb } from '../shared/jsb'
import type { GamepadProfile } from '.'

/**
 * 内置浏览器壳页（specs/2026-12-17-gamepad.md 9.6）：站外网页里没有客户端代码，焦点只在 header 的按钮之间移动；
 * ↑ / ↓ 和右摇杆由主进程在内容视图中心发可信的 mouseWheel；没有手柄菜单（header 上都有按钮）
 */
export function browserProfile(): GamepadProfile {
  let canGoBack = false
  jsb.on('browser:state', (s) => (canGoBack = !!s?.canGoBack))
  return {
    page: 'browser',
    scene: () => 'page',
    visibleTop: () => 0,
    back() {
      if (canGoBack) jsb.send('browser:back')
      else jsb.send('browser:go-main')
    },
    scroll(dx, dy) {
      jsb.send('gamepad:input', { type: 'wheel', dx, dy })
      return true
    },
  }
}

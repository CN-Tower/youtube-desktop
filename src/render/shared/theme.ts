import { jsb } from './jsb'

export type Theme = 'dark' | 'light'

export function currentTheme(): Theme {
  return document.documentElement.hasAttribute('dark') ? 'dark' : 'light'
}

/**
 * YouTube 暗色主题由 html[dark] 表示（docs 3 第 12 条）。变化时回调，并通知主进程更新窗口背景色。
 */
export function watchTheme(fn: (t: Theme) => void) {
  let last: Theme | null = null
  const check = () => {
    if (!document.documentElement) return
    const t = currentTheme()
    if (t === last) return
    last = t
    fn(t)
    jsb.send('app:theme', t)
  }
  new MutationObserver(check).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] })
  check()
}

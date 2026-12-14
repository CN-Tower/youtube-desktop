// 骨架 masthead（ytd-masthead.shell）的测量函数，配合 probe.mjs 的 --block 使用。
// 由 Playwright 序列化后在页面主世界执行，不能引用外部变量
export function measure() {
  const r = (el) => {
    if (!el) return null
    const b = el.getBoundingClientRect()
    return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]
  }
  const m = document.querySelector('ytd-masthead')
  const icons = [...document.querySelectorAll('ytd-masthead .masthead-skeleton-icon')].map(r)
  const wc = r(document.getElementById('ytdc-window-controls'))
  const iconsRight = icons.length ? Math.max(...icons.map((i) => i[0] + i[2])) : null
  return {
    viewport: innerWidth,
    // 'shell' 表示仍在骨架阶段；没有 shell 说明 --block 没挡住，YouTube 已经渲染了正式 masthead
    mastheadClass: m ? m.className.trim() : null,
    masthead: r(m),
    menu: r(document.querySelector('ytd-masthead.shell #menu-icon')),
    icons,
    iconsRight,
    windowControls: wc,
    nav: r(document.getElementById('ytdc-nav')),
    // 骨架宽度应等于窗口宽度；占位圆点不能超出窗口，也不能伸进 Windows 三键
    overflow: m ? Math.round(m.getBoundingClientRect().width) > innerWidth : null,
    overlapControls: wc && iconsRight !== null ? iconsRight > wc[0] : null,
  }
}

// 主界面主线程是否空闲、图标是否画出来（用法见同目录 SKILL.md 的"排查图标不显示"）。
// 在主世界执行，约 5s：统计 3s 内首页网格 refreshGridLayout 的调用次数，再看 requestIdleCallback 能否执行。
export async function measure() {
  const visibleEmptyIcons = (root) =>
    [...root.querySelectorAll('yt-icon')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.top < innerHeight && r.bottom > 0 && !el.querySelector('svg')
    })
  const empty = visibleEmptyIcons(document)
  const where = (el) =>
    el.closest('ytd-masthead') ? 'masthead' : el.closest('ytd-mini-guide-renderer, ytd-guide-renderer') ? 'guide' : 'page'

  // 包一层计数器，测完还原；宽度不变时正常应为 0
  let gridCalls = null
  const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer')
  const proto = grid && Object.getPrototypeOf(grid.polymerController ?? grid)
  if (proto && typeof proto.refreshGridLayout === 'function') {
    const orig = proto.refreshGridLayout
    gridCalls = 0
    proto.refreshGridLayout = function (...args) {
      gridCalls++
      return orig.apply(this, args)
    }
    await new Promise((r) => setTimeout(r, 3000))
    proto.refreshGridLayout = orig
  }

  // 主线程一直忙时 requestIdleCallback 不执行，YouTube 空闲时才渲染的图标就画不出来
  const t0 = performance.now()
  const idleMs = await Promise.race([
    new Promise((r) => requestIdleCallback(() => r(Math.round(performance.now() - t0)))),
    new Promise((r) => setTimeout(() => r(null), 2000)),
  ])
  const flags = window.ytcfg?.get?.('EXPERIMENT_FLAGS') ?? {}
  return {
    path: location.pathname,
    viewport: innerWidth,
    elementsPerRow: grid?.getAttribute('elements-per-row') ?? null,
    gridCallsIn3s: gridCalls,
    idleMs,
    emptyIcons: empty.length,
    emptyIconsWhere: [...new Set(empty.map(where))].join(','),
    renderWhenIdle: flags.wil_icon_render_when_idle ?? null,
  }
}

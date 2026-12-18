// 首页视频栏目（重大新闻等 rich shelf）的测量函数。由 Playwright 序列化后在页面主世界执行，不能引用外部变量
export function measure() {
  const safe = (fn) => {
    try {
      return fn()
    } catch (e) {
      return 'ERR ' + e
    }
  }
  const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer')
  const shelves = [...document.querySelectorAll('ytd-browse[page-subtype="home"] ytd-rich-shelf-renderer')].map((shelf) => {
    const ctrl = shelf.polymerController ?? shelf
    const items = [...shelf.querySelectorAll('ytd-rich-item-renderer')]
    return {
      title: safe(() => {
        const title = ctrl.data?.title
        return title?.simpleText ?? title?.runs?.map((r) => r.text).join('') ?? ''
      }),
      attrs: [...shelf.attributes]
        .filter((a) => a.name !== 'class')
        .map((a) => a.name),
      isShorts: safe(() => ctrl.isShortsShelf()),
      sizing: safe(() => ctrl.sizing),
      useResponsiveGrid: safe(() => ctrl.useResponsiveGrid),
      elementsPerRow: Number(shelf.getAttribute('elements-per-row')),
      currentElementsPerRow: safe(() => ctrl.currentElementsPerRow),
      itemWidth: Number(safe(() => ctrl.itemWidth)),
      cardWidth: safe(() => Math.round(items[0]?.getBoundingClientRect().width ?? 0)),
      rendered: items.length,
      contents: safe(() => ctrl.data?.contents?.length),
      expanded: safe(() => ctrl.data?.isExpanded),
      hasExpansionButton: safe(() => ctrl.hasExpansionButton),
    }
  })
  return {
    path: location.pathname,
    viewport: innerWidth,
    gridColumns: Number(grid?.getAttribute('elements-per-row')),
    gridCardWidth: safe(() => {
      const card = grid?.querySelector(':scope > #contents > ytd-rich-item-renderer')
      return Math.round(card?.getBoundingClientRect().width ?? 0)
    }),
    shelves,
  }
}

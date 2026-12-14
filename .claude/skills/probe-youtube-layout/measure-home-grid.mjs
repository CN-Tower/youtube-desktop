// 首页视频网格的测量函数。由 Playwright 序列化后在页面主世界执行，不能引用外部变量
export function measure() {
  const app = document.querySelector('ytd-app')
  const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer')
  if (!grid) return { path: location.pathname, grid: false }
  const contents = grid.querySelector(':scope > #contents')
  const kids = [...contents.children].filter((k) => k.getBoundingClientRect().width > 0)
  // 按 top 分行：v = 视频卡片，s = 栏目（Shorts 等），o = 其他（续加载占位）
  const rows = []
  for (const k of kids) {
    const b = k.getBoundingClientRect()
    let row = rows.find((r) => Math.abs(r.top - b.top) < 3)
    const kind = k.localName === 'ytd-rich-item-renderer' ? 'v' : k.localName === 'ytd-rich-section-renderer' ? 's' : 'o'
    if (!row) rows.push((row = { top: b.top, kind, items: [] }))
    row.items.push({ x: Math.round(b.x), w: Math.round(b.width), first: k.hasAttribute('is-in-first-column') })
  }
  const videoRows = rows.filter((r) => r.kind === 'v')
  const ctrl = grid.polymerController
  return {
    path: location.pathname,
    viewport: innerWidth,
    guide: app?.hasAttribute('guide-persistent-and-visible') ? 'persistent' : app?.hasAttribute('mini-guide-visible') ? 'mini' : 'hidden',
    elementsPerRow: Number(grid.getAttribute('elements-per-row')),
    itemsPerRowVar: getComputedStyle(grid).getPropertyValue('--ytd-rich-grid-items-per-row').trim(),
    // 行序列，如 "v5 s1 v5 s1 v5"
    layout: rows.slice(0, 8).map((r) => r.kind + r.items.length).join(' '),
    cardWidth: videoRows[0]?.items[0]?.w,
    // 除最后一行外每行都排满
    rowsFull: videoRows.slice(0, -1).every((r) => r.items.length === videoRows[0].items.length),
    // 每行只有第一张带 is-in-first-column，且左边缘对齐
    firstColumnOk: videoRows.every((r) => r.items[0].first && r.items.slice(1).every((i) => !i.first)),
    alignedX: [...new Set(videoRows.map((r) => r.items[0].x))].join('/'),
    // 控制器字段只有主世界能读到
    controller: ctrl && { containerWidth: ctrl.containerWidth, itemWidth: Math.round(ctrl.itemWidth * 100) / 100, typographyBump: ctrl.typographyBump, sizing: ctrl.sizing },
    videos: kids.filter((k) => k.localName === 'ytd-rich-item-renderer').length,
  }
}

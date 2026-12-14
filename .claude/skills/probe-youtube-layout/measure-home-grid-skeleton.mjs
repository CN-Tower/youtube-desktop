// 首页加载骨架的测量函数（用法见同目录 SKILL.md）。
// 配合 --block '*ytmainappweb*/js/*' 让页面停在服务器渲染的骨架阶段。
// 由 Playwright 序列化后在页面主世界执行，不能引用外部变量。
export function measure() {
  const media = document.querySelector('#home-page-skeleton #home-container-media')
  const guide = document.querySelector('#guide-skeleton')
  const cards = [...document.querySelectorAll('#home-page-skeleton .rich-grid-media-skeleton')]
  const rows = []
  for (const c of cards) {
    const r = c.getBoundingClientRect()
    let row = rows.find((x) => Math.abs(x.top - r.top) < 3)
    if (!row) rows.push((row = { top: Math.round(r.top), n: 0, widths: [] }))
    row.n++
    row.widths.push(Math.round(r.width))
  }
  const columns = media ? getComputedStyle(media).gridTemplateColumns.trim() : ''
  return {
    path: location.pathname,
    viewport: innerWidth,
    // 骨架是否还在（挡住主脚本时应该一直是 true）
    skeleton: !!media,
    // 骨架菜单占位：240 表示常驻菜单，72 表示迷你导航
    guideWidth: guide ? Math.round(guide.getBoundingClientRect().width) : null,
    // 骨架每行几个（例：4）；none 表示没量到
    columns: columns && columns !== 'none' ? columns.split(' ').length : 0,
    columnsCss: columns,
    firstRow: rows[0]?.n ?? 0,
    rows: rows.length,
    // 每行个数，如 [4,4,4,4,4,4]
    perRow: rows.slice(0, 10).map((r) => r.n),
    cardWidth: rows[0]?.widths[0],
    // 注入的列数变量（src/render/main/home-grid.ts 写入）
    columnsVar: getComputedStyle(document.documentElement).getPropertyValue('--ytdc-home-columns').trim(),
    // 正式网格是否已经出现
    homeGrid: !!document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer'),
  }
}

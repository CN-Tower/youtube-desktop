/**
 * 首页视频网格每行的视频数（home-grid 1.2、5.1）。
 * 判断宽度是页面 CSS 视口宽度，左侧菜单常驻展开时减去菜单宽度（240px）。
 */

/** 首页每行视频数的断点（home-grid 1.2）：从大到小排列，判断宽度不小于 minWidth 时取对应列数 */
export const HOME_GRID_BREAKPOINTS: ReadonlyArray<readonly [minWidth: number, columns: number]> = [
  [1500, 5],
  [1200, 4],
]

/** 判断宽度小于所有断点时的列数 */
export const HOME_GRID_MIN_COLUMNS = 3

/**
 * 首页每行视频数。viewportWidth 是页面 CSS 视口宽度；persistentGuideWidth 是常驻菜单宽度，
 * 没有常驻菜单（迷你导航、悬浮抽屉）时传 0。
 */
export function homeGridColumns(viewportWidth: number, persistentGuideWidth: number): number {
  const guide = Number.isFinite(persistentGuideWidth) && persistentGuideWidth > 0 ? persistentGuideWidth : 0
  const width = viewportWidth - guide
  for (const [min, columns] of HOME_GRID_BREAKPOINTS) if (width >= min) return columns
  return HOME_GRID_MIN_COLUMNS
}

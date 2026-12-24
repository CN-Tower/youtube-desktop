/**
 * 手柄焦点导航的方向选择（specs/2026-12-17-gamepad.md 8.3）。纯函数，不依赖 DOM，矩形用视口坐标（CSS 像素）。
 */
export interface NavRect {
  x: number
  y: number
  w: number
  h: number
}
export type NavDir = 'up' | 'down' | 'left' | 'right'

export interface NavCandidate {
  rect: NavRect
  region: string
}

/** 主轴上的打分权重，同 Android 的 FocusFinder：主轴距离优先 */
const MAJOR_WEIGHT = 13
/** 候选中心至少要比当前中心往前这么多，才算在这个方向上 */
const MIN_STEP = 4

/**
 * 把矩形换到"向下"的坐标系：lo / hi 是主轴的起止，slo / shi 是副轴的起止。
 * 向上、向左把主轴取反，之后的规则都按向下写
 */
function project(r: NavRect, dir: NavDir) {
  if (dir === 'down') return { lo: r.y, hi: r.y + r.h, slo: r.x, shi: r.x + r.w }
  if (dir === 'up') return { lo: -(r.y + r.h), hi: -r.y, slo: r.x, shi: r.x + r.w }
  if (dir === 'right') return { lo: r.x, hi: r.x + r.w, slo: r.y, shi: r.y + r.h }
  return { lo: -(r.x + r.w), hi: -r.x, slo: r.y, shi: r.y + r.h }
}

interface Scored {
  index: number
  major: number
  minor: number
  aligned: boolean
  sameRegion: boolean
}

function best(list: Scored[], size: number): number {
  if (!list.length) return -1
  // 同行、同列优先：同列里最近的候选不比全体最近的远出一个当前目标的尺寸，就只在同列里选（gamepad 8.3 第 3 步）
  const minMajor = Math.min(...list.map((c) => c.major))
  const aligned = list.filter((c) => c.aligned)
  let pool = list
  if (aligned.length && Math.min(...aligned.map((c) => c.major)) <= minMajor + size) pool = aligned
  let pick = pool[0]!
  let pickScore = Infinity
  for (const c of pool) {
    const score = c.major * c.major * MAJOR_WEIGHT + c.minor * c.minor
    if (score < pickScore) {
      pickScore = score
      pick = c
    }
  }
  return pick.index
}

/**
 * 从 from 往 dir 方向找下一个目标，返回候选的下标，没有合适的返回 -1（gamepad 8.3）。
 * screen 是一屏的长度（同区域优先只看一屏以内的候选），不传时不限制
 */
export function pickNext(
  from: NavRect,
  dir: NavDir,
  cands: readonly NavCandidate[],
  fromRegion: string,
  screen = Infinity,
): number {
  const f = project(from, dir)
  const fc = (f.lo + f.hi) / 2
  const fsc = (f.slo + f.shi) / 2
  const size = f.hi - f.lo
  const scored: Scored[] = []
  const contains = (a: NavRect, b: NavRect) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h
  cands.forEach((cand, index) => {
    // 包住当前目标、或被当前目标包住的元素不算一个方向上的目标
    if (contains(cand.rect, from) || contains(from, cand.rect)) return
    const c = project(cand.rect, dir)
    // 方向过滤：中心在前面，并且远端越过当前目标的远端（排除包住当前目标的大元素）
    if ((c.lo + c.hi) / 2 <= fc + MIN_STEP || c.hi <= f.hi) return
    scored.push({
      index,
      major: Math.max(0, c.lo - f.hi),
      minor: Math.abs((c.slo + c.shi) / 2 - fsc),
      aligned: c.slo < f.shi && c.shi > f.slo,
      sameRegion: cand.region === fromRegion,
    })
  })
  // 同区域优先：先只看同一区域、一屏以内的，没有再看全部（gamepad 8.3 第 5 步）
  const local = scored.filter((c) => c.sameRegion && c.major <= screen)
  const hit = best(local, size)
  return hit >= 0 ? hit : best(scored, size)
}

/** 离 point 最近的候选（目标被 YouTube 重新渲染掉、滚动后重新选目标时用），没有候选返回 -1 */
export function nearest(point: { x: number; y: number }, cands: readonly { rect: NavRect }[]): number {
  let pick = -1
  let d = Infinity
  cands.forEach((c, i) => {
    const dx = Math.max(c.rect.x - point.x, 0, point.x - (c.rect.x + c.rect.w))
    const dy = Math.max(c.rect.y - point.y, 0, point.y - (c.rect.y + c.rect.h))
    const dist = dx * dx + dy * dy
    if (dist < d) {
      d = dist
      pick = i
    }
  })
  return pick
}

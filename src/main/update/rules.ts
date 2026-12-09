import { createHash } from 'node:crypto'
import semver from 'semver'

/**
 * update.json 里的一条增量更新配置。
 * 读取时已经按 parsePatches 整理过：字符串字段去掉首尾空白，缺失时为空字符串。
 */
export interface PatchInfo {
  /** 是否开启，只有 true 才生效 */
  on: boolean
  /** 增量版本，必须和增量包里 package.json 的 version 一致；不是合法版本号时为空 */
  v: string
  /** 分桶盐值；换盐值会重新打散分桶 */
  s: string
  /** 命中的桶："0~10" 为 0 到 10 号（含两端），"5" 只有 5 号；为空时只有白名单能命中 */
  b: string
  /** 桶总数，默认 1000 */
  bc: number
  /** 可升级的最低版本（含），按正在运行的版本比较；为空不限 */
  sv: string
  /** 可升级的最高版本（含），按正在运行的版本比较；为空不限 */
  ev: string
  /** 白名单：逗号分隔的设备 ID，命中时不看分桶 */
  wl: string
  /** 黑名单：逗号分隔的设备 ID，命中时不升级（优先于白名单） */
  bl: string
  /** Windows 的增量包（update-win-v<版本>.zip）下载地址 */
  uw: string
  /** macOS 的增量包（update-mac-v<版本>.zip）下载地址 */
  um: string
  /** Linux 的增量包（update-linux-v<版本>.zip）下载地址 */
  ul: string
}

export interface PatchContext {
  /** 安装包的版本 */
  base: string
  /** 正在运行的版本；运行增量包时是增量版本 */
  running: string
  platform: NodeJS.Platform
  /** 本机的设备 ID，用于分桶和黑白名单 */
  deviceId: string
  /** 加载失败过的增量版本，不再选它 */
  failed: string
}

const DEFAULT_BUCKET_COUNT = 1000

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** 整理 update.json（{ patchs: [...] }）；格式不对时抛错，单条配置里类型不对的字段按空值处理 */
export function parsePatches(data: unknown): PatchInfo[] {
  const list = data && typeof data === 'object' ? (data as Record<string, unknown>).patchs : undefined
  if (!Array.isArray(list)) throw new Error('update.json: patchs is not an array')
  return list
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map((p) => ({
      on: p.on === true,
      v: semver.valid(str(p.v)) ?? '',
      s: str(p.s),
      b: str(p.b),
      bc: typeof p.bc === 'number' && Number.isInteger(p.bc) && p.bc > 0 ? p.bc : DEFAULT_BUCKET_COUNT,
      sv: str(p.sv),
      ev: str(p.ev),
      wl: str(p.wl),
      bl: str(p.bl),
      uw: str(p.uw),
      um: str(p.um),
      ul: str(p.ul),
    }))
}

/** 当前平台的增量包下载地址 */
export function patchUrl(p: PatchInfo, platform: NodeJS.Platform) {
  if (platform === 'win32') return p.uw
  if (platform === 'darwin') return p.um
  if (platform === 'linux') return p.ul
  return ''
}

/** 设备在一条配置里的桶号：md5(设备 ID + 盐值) 的前 8 位十六进制对桶总数取余 */
export function patchBucket(deviceId: string, salt: string, count: number) {
  return parseInt(createHash('md5').update(`${deviceId}${salt}`).digest('hex').slice(0, 8), 16) % count
}

function inList(list: string, id: string) {
  return list.split(',').some((item) => item.trim() === id)
}

function inBuckets(range: string, bucket: number) {
  const m = /^(\d+)(?:\s*~\s*(\d+))?$/.exec(range)
  if (!m) return false
  const start = Number(m[1])
  const end = m[2] === undefined ? start : Number(m[2])
  return bucket >= start && bucket <= end
}

/** 这台设备是否命中一条配置（不管是不是已经在运行这个版本） */
export function matchPatch(p: PatchInfo, ctx: PatchContext) {
  if (!p.on || !p.v || !patchUrl(p, ctx.platform)) return false
  // 不比安装包新的增量包，入口（app/index.js）不会加载
  if (!semver.gt(p.v, ctx.base) || p.v === ctx.failed) return false
  // 版本范围写错时按不命中处理，不会因为配置错误扩大升级范围
  if (p.sv && !(semver.valid(p.sv) && semver.gte(ctx.running, p.sv))) return false
  if (p.ev && !(semver.valid(p.ev) && semver.lte(ctx.running, p.ev))) return false
  if (inList(p.bl, ctx.deviceId)) return false
  if (inList(p.wl, ctx.deviceId)) return true
  return inBuckets(p.b, patchBucket(ctx.deviceId, p.s, p.bc))
}

/**
 * 命中的配置里版本最高的一条，没有命中时返回 null。
 * 正在运行的版本命中时也会被选中（调用方据此不再下载），否则列表里同时有新旧两个版本时会来回切换。
 * 把出问题的版本关掉（on: false）后，会选中剩下的较低版本，用来回滚。
 */
export function pickPatch(list: PatchInfo[], ctx: PatchContext): PatchInfo | null {
  let best: PatchInfo | null = null
  for (const p of list) {
    if (matchPatch(p, ctx) && (!best || semver.gt(p.v, best.v))) best = p
  }
  return best
}

/**
 * 本次启动是否是增量更新后第一次运行新版本（主页面提示"版本已更新到 vx"）：
 * - 运行的是安装包（running 等于 base）：不提示，全量安装、重新安装都走这里；
 * - 没有上次运行的记录：提示。记录由这段代码写入，没有记录说明带这段代码的增量包是第一次运行，
 *   也就是从不带记录的旧版本刚更新过来；
 * - 比上次运行的版本高才提示，回滚到较低的增量版本不提示。
 */
export function isJustUpdated(running: string, base: string, last: string | undefined) {
  if (running === base || !semver.valid(running)) return false
  if (!last || !semver.valid(last)) return true
  return semver.gt(running, last)
}

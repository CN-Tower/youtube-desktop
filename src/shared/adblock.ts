/**
 * 广告屏蔽的规则数据（specs/2026-12-15-ad-block.md，代码注释里的"ad-block x.y"）。
 * 只放数据和纯函数：主世界 hook 读裁剪路径，主进程读网络规则，单元测试直接测这里。
 * 规则对照 uBlock Origin（uAssets）和 AdGuard 的 YouTube 规则整理，快照版本见 ad-block 附录 A。
 */

/**
 * L1 响应裁剪的一条规则（ad-block 5.1.3）。`path` 的语法是 uBO json-prune 的子集：
 * - `a.b.c`：逐级访问属性，删除最后一级；
 * - `[]`：遍历数组的每个元素；
 * - `[-]`：删除数组里"后续路径存在且值为真"的元素，`[-]` 后面只能跟属性名。
 * 路径第一段在对象上不存在时立即返回，所以对每个 JSON.parse 结果都执行也只多几次 `in` 检查。
 *
 * `guard`：从"要删字段所在的对象"出发的路径，存在且值为真时才删。
 */
export interface AdPruneRule {
  path: string
  guard?: string
}

/**
 * 真实 player 响应的特征：带 SABR 视频流地址。YouTube 每次跳转都会构造几个带广告字段的假 player 响应，
 * 送进 JSON.parse 和 new Response(...).json()，看广告字段还在不在，以此判断有没有装拦截器
 * （2026-12-15 实测，ad-block 附录 D）。假响应没有这个地址，带上 guard 就只删真实响应里的广告。
 * AdGuard 的 YouTube 规则用的是同一个条件（ad-block 2.1）。
 */
const REAL_PLAYER_RESPONSE = 'streamingData.serverAbrStreamingUrl'

const PLAYER_AD_FIELDS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams']

export const AD_PRUNE_RULES: readonly AdPruneRule[] = [
  // player 响应：冷启动的 ytInitialPlayerResponse、站内跳转的 /player；/next 等接口里嵌套的 playerResponse；
  // /get_watch 的顶层是数组
  ...['', 'playerResponse.', '[].playerResponse.'].flatMap((prefix) =>
    PLAYER_AD_FIELDS.map((field) => ({ path: prefix + field, guard: REAL_PLAYER_RESPONSE })),
  ),
  // Shorts 信息流（/youtubei/v1/reel/reel_watch_sequence）里的广告条目
  { path: 'entries.[-].command.reelWatchEndpoint.adClientParams.isAd' },
  { path: 'reelWatchSequenceResponse.entries.[-].command.reelWatchEndpoint.adClientParams.isAd' },
  // 首页信息流（ytInitialData、/youtubei/v1/browse）里的广告卡片
  {
    path: 'contents.twoColumnBrowseResultsRenderer.tabs.[].tabRenderer.content.richGridRenderer.contents.[-].richItemRenderer.content.adSlotRenderer',
  },
]

/** 冷启动时内联脚本直接赋值的全局变量：对象字面量不经过 JSON.parse，用 setter 裁剪（ad-block 5.1.2） */
export const AD_INITIAL_VARS: readonly string[] = ['ytInitialPlayerResponse', 'ytInitialData']

/**
 * L4 网络拦截（ad-block 5.4）：webRequest 的 filter，由 Chromium 先过滤，不匹配的请求（视频分片等）不进主进程 JS。
 * 只拦广告上报，是 uBO 默认列表在 youtube.com 上的子集。
 */
export const AD_NETWORK_URL_PATTERNS: readonly string[] = [
  '*://www.youtube.com/pagead/*',
  '*://www.youtube.com/youtubei/v1/player/ad_break*',
  '*://www.youtube.com/api/stats/ads*',
  '*://www.youtube.com/pcs/activeview*',
]

/** 每条 pattern 对应的路径前缀，`isBlockedAdRequest` 在 filter 之外再精确判断一次 */
const BLOCKED_PATH_PREFIXES = ['/pagead/', '/youtubei/v1/player/ad_break', '/api/stats/ads', '/pcs/activeview']

/**
 * 永不拦截：YouTube 用它们判断是否装了拦截器，拦了反而会被识别（ad-block 2.1）。
 * - `/api/stats/atr`：uBO 用 badfilter 撤销过这条屏蔽；
 * - `static.doubleclick.net/instream/ad_status.js`：AdGuard 的反反拦截规则保留它。
 * 后者不在 AD_NETWORK_URL_PATTERNS 里，写在这里防止以后加 doubleclick 规则时误拦。
 */
const NEVER_BLOCK: readonly { host: string; path: string }[] = [
  { host: 'www.youtube.com', path: '/api/stats/atr' },
  { host: 'static.doubleclick.net', path: '/instream/ad_status.js' },
]

/** L4：请求地址是否是要拦的广告上报 */
export function isBlockedAdRequest(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (NEVER_BLOCK.some((r) => u.hostname === r.host && u.pathname.startsWith(r.path))) return false
  if (u.hostname !== 'www.youtube.com') return false
  return BLOCKED_PATH_PREFIXES.some((p) => u.pathname.startsWith(p))
}

/** 同步通道 app:adblock 的返回值：preload 在页面脚本之前读取，决定是否安装 hook 和样式（ad-block 4.3） */
export interface AdblockConfig {
  enabled: boolean
  /** 未打包时为真：主世界 hook 每次裁剪都 console.debug，用来确认走的是哪个 hook 点（ad-block 9） */
  debug: boolean
}

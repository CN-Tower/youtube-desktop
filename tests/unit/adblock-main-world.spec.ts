import vm from 'node:vm'
import { expect, test } from '@playwright/test'
import { AD_INITIAL_VARS, AD_PRUNE_RULES } from '../../src/shared/adblock'
import { adblockMainWorld } from '../../src/render/shared/adblock-main-world'

/**
 * 主世界 hook 会被 executeInMainWorld 序列化后执行（ad-block 5.1.4）。这里同样只用它的源码，
 * 在 node:vm 的新上下文里运行：引用了函数外的变量就会报错。上下文里补上页面才有的几个类的最小替身。
 */
const STUBS = `
  const nativeParse = JSON.parse
  globalThis.Response = class Response {
    constructor(body) { this.body = body }
    json() { return Promise.resolve(nativeParse(this.body)) }
  }
  globalThis.XMLHttpRequest = class XMLHttpRequest {
    constructor(responseType, body) { this.responseType = responseType; this.body = body }
    get response() { return this.responseType === 'json' ? nativeParse(this.body) : this.body }
  }
  globalThis.HTMLIFrameElement = class HTMLIFrameElement {
    constructor(win) { this.win = win }
    get contentWindow() { return this.win }
    get contentDocument() { return this.win ? { defaultView: this.win } : null }
  }
`

function page(opts: { debug?: boolean; before?: string } = {}) {
  const logs: unknown[][] = []
  const ctx = vm.createContext({ console: { debug: (...a: unknown[]) => logs.push(a) } })
  vm.runInContext(STUBS + (opts.before ?? ''), ctx)
  const call = `(${adblockMainWorld.toString()})(${JSON.stringify(AD_PRUNE_RULES)}, ${JSON.stringify(AD_INITIAL_VARS)}, ${!!opts.debug})`
  vm.runInContext(call, ctx)
  const run = <T = any>(code: string): T => vm.runInContext(code, ctx)
  return { ctx, run, logs }
}

const PLAYER = JSON.stringify({
  playabilityStatus: { status: 'OK' },
  streamingData: { adaptiveFormats: [], serverAbrStreamingUrl: 'https://rr1---sn-x.googlevideo.com/videoplayback?sabr=1' },
  adPlacements: [{ adPlacementRenderer: {} }],
  adSlots: [{ adSlotRenderer: {} }],
  playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
  adBreakHeartbeatParams: 'Q0FB',
  videoDetails: { videoId: 'abc' },
})

const AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams']
/** 最小的"真实" player 响应：带 SABR 视频流地址，广告字段才会被删 */
const REAL = `{"streamingData":{"serverAbrStreamingUrl":"https://x"},"adPlacements":1,"a":2}`

test('JSON.parse results lose the ad fields and keep everything else', () => {
  const { run } = page()
  const r = run(`JSON.parse(${JSON.stringify(PLAYER)})`)
  for (const k of AD_KEYS) expect(k in r).toBe(false)
  expect(r.videoDetails.videoId).toBe('abc')
  expect(r.playabilityStatus.status).toBe('OK')
})

test('probe objects without a real stream keep their ad fields', () => {
  // 2026-12-15 实测：YouTube 每次跳转都把这种对象送进 JSON.parse 和 Response.json，看广告字段还在不在
  const { run } = page()
  const probe = { adPlacements: true, playerAds: true, playerResponse: { adPlacements: true, playerAds: true, playerConfig: {} }, playerConfig: {} }
  expect(run(`JSON.parse(${JSON.stringify(JSON.stringify(probe))})`)).toEqual(probe)
  // 带广告字段、但没有 SABR 视频流地址的 player 响应（YouTube 构造的假响应）同样不动
  const fake = { streamingData: { formats: [] }, adPlacements: [{}], adSlots: [{}], playerAds: [{}], videoDetails: { videoId: 'ux' } }
  expect(run(`JSON.parse(${JSON.stringify(JSON.stringify(fake))})`)).toEqual(fake)
})

test('nested player responses (/next, /get_watch) are pruned too', () => {
  const { run } = page()
  const player = JSON.parse(PLAYER)
  const next = run(`JSON.parse(${JSON.stringify(JSON.stringify({ playerResponse: player, contents: {} }))})`)
  for (const k of AD_KEYS) expect(k in next.playerResponse).toBe(false)
  const watch = run(`JSON.parse(${JSON.stringify(JSON.stringify([{ playerResponse: player }, { response: {} }]))})`)
  for (const k of AD_KEYS) expect(k in watch[0].playerResponse).toBe(false)
  expect(watch).toHaveLength(2)
})

test('Response.prototype.json and XHR json responses are pruned', async () => {
  const { run } = page()
  const fromFetch = await run<Promise<any>>(`new Response(${JSON.stringify(PLAYER)}).json()`)
  for (const k of AD_KEYS) expect(k in fromFetch).toBe(false)
  const fromXhr = run(`new XMLHttpRequest('json', ${JSON.stringify(PLAYER)}).response`)
  for (const k of AD_KEYS) expect(k in fromXhr).toBe(false)
  // 文本响应原样返回，留给页面自己 JSON.parse（那一步会被裁剪）
  expect(run(`new XMLHttpRequest('', '{"adPlacements":1}').response`)).toBe('{"adPlacements":1}')
})

test('the inline ytInitialPlayerResponse / ytInitialData assignment is pruned', () => {
  const { run } = page()
  run(`var ytInitialPlayerResponse = ${PLAYER}; var ytInitialData = { contents: { twoColumnBrowseResultsRenderer: { tabs: [
    { tabRenderer: { content: { richGridRenderer: { contents: [
      { richItemRenderer: { content: { videoRenderer: { videoId: 'v1' } } } },
      { richItemRenderer: { content: { adSlotRenderer: {} } } },
      { richItemRenderer: { content: { videoRenderer: { videoId: 'v2' } } } },
    ] } } } },
  ] } } }`)
  const player = run('ytInitialPlayerResponse')
  for (const k of AD_KEYS) expect(k in player).toBe(false)
  expect(player.videoDetails.videoId).toBe('abc')
  const items = run('ytInitialData.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.richGridRenderer.contents')
  expect(items.map((i: any) => i.richItemRenderer.content.videoRenderer?.videoId)).toEqual(['v1', 'v2'])
})

test('Shorts ad entries are removed, entries with isAd false are kept', () => {
  const { run } = page()
  const entry = (id: string, isAd?: boolean) => ({ command: { reelWatchEndpoint: { videoId: id, ...(isAd === undefined ? {} : { adClientParams: { isAd } }) } } })
  const body = JSON.stringify({ entries: [entry('a'), entry('ad', true), entry('b', false)] })
  const r = run(`JSON.parse(${JSON.stringify(body)})`)
  expect(r.entries.map((e: any) => e.command.reelWatchEndpoint.videoId)).toEqual(['a', 'b'])
})

test('unrelated JSON and primitives come back unchanged, with the same identity', () => {
  const { run } = page()
  expect(run(`JSON.parse('{"a":1,"ads":[2]}')`)).toEqual({ a: 1, ads: [2] })
  expect(run(`JSON.parse('42')`)).toBe(42)
  expect(run(`JSON.parse('null')`)).toBe(null)
  expect(run(`JSON.parse('"adPlacements"')`)).toBe('adPlacements')
  // reviver 照常生效
  expect(run(`JSON.parse('{"a":1}', (k, v) => (k === 'a' ? v + 1 : v)).a`)).toBe(2)
  // 原地裁剪：页面拿到的还是它赋值 / 解析出的那个对象
  expect(run(`(() => { const o = { streamingData: { serverAbrStreamingUrl: 'x' }, adSlots: [], a: 1 }; ytInitialPlayerResponse = o; return ytInitialPlayerResponse === o && !('adSlots' in o) })()`)).toBe(true)
})

test('JSON.parse errors still throw like the original', () => {
  const { run } = page()
  // 错误对象来自 vm 上下文自己的 SyntaxError，按名字判断
  expect(run(`(() => { try { JSON.parse('{bad') } catch (e) { return e.name } })()`)).toBe('SyntaxError')
})

test('a frozen hook point is skipped without breaking the others', async () => {
  // 页面脚本（如 YouTube 的 bc-def）先冻结了 JSON.parse：其余 hook 照常安装，函数本身不抛错
  const { run } = page({ before: `Object.defineProperty(JSON, 'parse', { writable: false, configurable: false })` })
  // JSON.parse 没装上：真实响应里的广告字段还在
  expect('adPlacements' in run(`JSON.parse('${REAL}')`)).toBe(true)
  const fromFetch = await run<Promise<any>>(`new Response('${REAL}').json()`)
  expect('adPlacements' in fromFetch).toBe(false)
})

test('same-origin iframes get the same hooks on first access', () => {
  const child = vm.createContext({})
  const childGlobal = vm.runInContext('globalThis', child)
  const { ctx, run } = page()
  ctx.childWindow = childGlobal
  run(`new HTMLIFrameElement(childWindow).contentWindow`)
  expect('adPlacements' in vm.runInContext(`JSON.parse('${REAL}')`, child)).toBe(false)
  // 跨源 iframe 访问属性会抛错，getter 照常返回窗口
  const crossOrigin = new Proxy({}, { get: () => { throw new Error('SecurityError') } })
  ctx.crossOrigin = crossOrigin
  expect(run(`new HTMLIFrameElement(crossOrigin).contentWindow === crossOrigin`)).toBe(true)
})

test('debug mode logs which hook point pruned what', () => {
  const { run, logs } = page({ debug: true })
  run(`JSON.parse(${JSON.stringify(PLAYER)})`)
  expect(logs).toContainEqual(['[ytdc-adblock]', 'parse', 'adPlacements', 1])
  const quiet = page()
  quiet.run(`JSON.parse(${JSON.stringify(PLAYER)})`)
  expect(quiet.logs).toEqual([])
})

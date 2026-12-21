// 广告屏蔽验证场景（specs/2026-12-15-ad-block.md 第 10.2 节）：依次打开几个热门视频，采样播放器是否进入广告状态，
// 读播放器实际拿到的 player 响应里有没有广告字段，并统计主世界 hook 在哪个 hook 点裁剪了什么。
// 默认按"开关打开"判定；加 --settings '{"adBlock":false}' 跑一遍作为对照，只报告不判定。
import fs from 'node:fs'
import path from 'node:path'

const VIDEOS = (process.env.YTDC_ADBLOCK_VIDEOS ?? 'kJQP7kiw5Fk,JGwWNGJdvx8,RgKAFK5djSk,OPf0YbXqDm0,9bZkp7q19f0,fJ9rUzIMcZQ,hT_nvWreIhg,YQHsXMglC9A')
  .split(',')
  .filter(Boolean)
/** 每个视频从开始加载起采样多久（广告在起播时出现） */
const SAMPLE_MS = Number(process.env.YTDC_ADBLOCK_SAMPLE_MS ?? 12000)
const AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams']

export async function run({ main, player, sleep, ev, check, opt, dataDir }) {
  const enabled = !opt.settings || JSON.parse(opt.settings).adBlock !== false
  console.log(`# 广告屏蔽 ${enabled ? '打开' : '关闭（对照）'}，${VIDEOS.length} 个视频，每个采样 ${SAMPLE_MS}ms`)

  // 主世界 hook 打开时会 console.debug('[ytdc-adblock]', hook 点, 路径, 个数)（未打包时才输出）
  const hits = {}
  player.on('console', (m) => {
    const t = m.text()
    if (!t.startsWith('[ytdc-adblock]')) return
    const [, via, p] = t.split(' ')
    hits[`${via} ${p}`] = (hits[`${via} ${p}`] ?? 0) + 1
  })
  // 广告相关请求：开关关闭时用来确认 YouTube 有没有走广告流程（投放、展示上报）
  const AD_REQ = /\/pagead\/|\/api\/stats\/ads|\/pcs\/activeview|\/ptracking|doubleclick\.net|googlesyndication\.com|googleadservices\.com/
  const adRequests = {}
  player.on('request', (r) => {
    if (!AD_REQ.test(r.url())) return
    const u = new URL(r.url())
    const k = u.hostname + u.pathname.split('/').slice(0, 3).join('/')
    adRequests[k] = (adRequests[k] ?? 0) + 1
  })
  // L4 拦下的请求在页面里表现为 net::ERR_BLOCKED_BY_CLIENT
  const blocked = {}
  player.on('requestfailed', (r) => {
    if (!/BLOCKED_BY_CLIENT/.test(r.failure()?.errorText ?? '')) return
    const p = new URL(r.url()).pathname.split('/').slice(0, 4).join('/')
    blocked[p] = (blocked[p] ?? 0) + 1
  })

  // 广告投放按地区：YouTube 给这次会话判定的国家 / 地区（代理出口），没有广告的地区对照组也看不到广告
  const region = await ev(player, () => window.ytcfg?.get?.('INNERTUBE_CONTEXT')?.client?.gl ?? null)
  console.log(`# YouTube 判定的地区 gl=${region}`)

  // 1. 两个页面都装上了 hook 和样式
  for (const [name, page] of [['main', main], ['player', player]]) {
    const st = await ev(page, () => {
      const desc = Object.getOwnPropertyDescriptor(JSON, 'parse')
      const probe = document.createElement('ytd-search-pyv-renderer')
      document.body.append(probe)
      const hidden = getComputedStyle(probe).display === 'none'
      probe.remove()
      return {
        hooked: Function.prototype.toString.call(JSON.parse) !== 'function parse() { [native code] }',
        // YouTube 的 bc-def 会把 JSON.parse 冻结成不可写；冻结的是我们的包装说明 hook 抢在了它前面
        writable: desc?.writable,
        cssHidden: hidden,
      }
    })
    if (enabled) {
      check(`${name}: JSON.parse 已包装`, st.hooked === true, st)
      check(`${name}: 广告位样式已注入`, st.cssHidden === true)
    } else {
      check(`${name}: 关闭时 JSON.parse 是原生函数`, st.hooked === false, st)
      check(`${name}: 关闭时没有注入样式`, st.cssHidden === false)
    }
  }

  // 2. 逐个打开视频：冷启动走 ytInitialPlayerResponse，播放器数据里不能有广告字段，也不能进入广告状态
  const rows = []
  for (const id of VIDEOS) {
    const url = `https://www.youtube.com/watch?v=${id}`
    await ev(player, (u) => { location.href = u }, url)
    const start = Date.now()
    let adShowing = 0
    let samples = 0
    let playing = false
    // 从开始导航到正片播放过 0.5s 的时间：假缓冲（SABR backoff）会让它变长
    let startMs = null
    while (Date.now() - start < SAMPLE_MS) {
      await sleep(250)
      const s = await ev(player, () => {
        const p = document.querySelector('#movie_player')
        const v = p?.querySelector('video')
        return { ad: !!p?.classList.contains('ad-showing'), t: v?.currentTime ?? 0, onPage: location.search }
      })
      if (s.error || !s.onPage?.includes(id)) continue
      samples++
      if (s.ad) adShowing++
      if (s.t > 0.5 && !s.ad && !playing) {
        playing = true
        startMs = Date.now() - start
      }
    }
    const data = await ev(player, (keys) => {
      const pick = (o) => (o ? keys.filter((k) => k in o) : null)
      const p = document.querySelector('#movie_player')
      const resp = p?.getPlayerResponse?.()
      return {
        initial: pick(window.ytInitialPlayerResponse),
        player: pick(resp),
        status: resp?.playabilityStatus?.status ?? null,
      }
    }, AD_KEYS)
    rows.push({ id, samples, adShowing, playing, startMs, ...data })
    console.log(`  ${id} 采样 ${samples} 次，广告状态 ${adShowing} 次，正片 ${playing ? `${startMs}ms 起播` : '未播放'}，状态 ${data.status}，` +
      `initial 广告字段 ${JSON.stringify(data.initial)}，player 广告字段 ${JSON.stringify(data.player)}`)
  }

  const starts = rows.map((r) => r.startMs).filter((x) => x !== null).sort((a, b) => a - b)
  if (starts.length) console.log(`# 起播时间：中位数 ${starts[Math.floor(starts.length / 2)]}ms，最长 ${starts[starts.length - 1]}ms`)

  if (enabled) {
    check('所有视频都没有进入广告状态', rows.every((r) => r.adShowing === 0), rows.filter((r) => r.adShowing).map((r) => r.id))
    check('播放器数据里没有广告字段', rows.every((r) => !r.player?.length && !r.initial?.length),
      rows.filter((r) => r.player?.length || r.initial?.length).map((r) => r.id))
    const playable = rows.filter((r) => r.status === 'OK')
    check('可播放的视频正片都开始播放了', playable.every((r) => r.playing), playable.filter((r) => !r.playing).map((r) => r.id))
  } else {
    // 只有 adBreakHeartbeatParams 不代表排了广告：真正排了广告时会有 adPlacements / playerAds，播放器会进入 ad-showing
    const scheduled = (r) => [...(r.player ?? []), ...(r.initial ?? [])].some((k) => k !== 'adBreakHeartbeatParams')
    console.log(`# 对照：${rows.filter(scheduled).length}/${rows.length} 个视频的数据里排了广告，` +
      `${rows.filter((r) => r.adShowing).length}/${rows.length} 个视频播放了广告`)
  }

  // 3. 站内跳转：点推荐栏里的视频，走 /youtubei/v1/player，不是冷启动
  const before = await ev(player, () => location.search)
  const clicked = await ev(player, () => {
    const a = [...document.querySelectorAll('#secondary a[href^="/watch?v="]')].find((x) => x.getClientRects().length)
    if (!a) return false
    a.click()
    return true
  })
  if (clicked === true) {
    let ad = 0
    for (let i = 0; i < SAMPLE_MS / 250; i++) {
      await sleep(250)
      const s = await ev(player, () => !!document.querySelector('#movie_player.ad-showing'))
      if (s === true) ad++
    }
    const after = await ev(player, (keys) => {
      const resp = document.querySelector('#movie_player')?.getPlayerResponse?.()
      return { search: location.search, ads: resp ? keys.filter((k) => k in resp) : null }
    }, AD_KEYS)
    const navigated = after.search !== before
    console.log(`  站内跳转 ${navigated ? after.search : '未发生'}，广告状态 ${ad} 次，player 广告字段 ${JSON.stringify(after.ads)}`)
    if (enabled && navigated) check('站内跳转后没有广告', ad === 0 && !after.ads?.length, after)
  } else console.log('SKIP 推荐栏没有可点的视频')

  console.log(`# hook 命中（未打包时才有）：${JSON.stringify(hits)}`)
  console.log(`# 广告相关请求：${JSON.stringify(adRequests)}`)
  console.log(`# L4 拦下的请求：${JSON.stringify(blocked)}`)
  const log = path.join(dataDir, 'logs', 'main.log')
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n') : []
  const fallback = lines.filter((l) => l.includes('[adblock] fallback'))
  if (enabled) check('L3 兜底没有命中（命中说明 L1 漏了广告）', fallback.length === 0, fallback.slice(0, 3))
  for (const l of lines.filter((x) => x.includes('[adblock] network'))) console.log('  ' + l)
}

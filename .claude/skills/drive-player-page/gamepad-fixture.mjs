// 离线跑手柄场景（specs/2026-12-17-gamepad.md 16.2）：连不上 YouTube 时，用 Playwright 的 context.route 把 youtube.com 和
// example.com 换成本地夹具页面（网格、左侧菜单、卡片的更多操作弹层、播放器、长网页），再把应用交给场景脚本。
// 夹具只模仿手柄模块依赖的 DOM 结构（SEL 里的选择器），不跑 YouTube 的脚本；真实页面上的选择器是否命中要用 run.mjs 验证。
// 用法见同目录 SKILL.md"手柄场景"。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: process.cwd() },
    scenario: { type: 'string' },
    mode: { type: 'string', default: 'single' },
    zoom: { type: 'string' },
    size: { type: 'string', default: '1280x800' },
    shots: { type: 'string' },
    data: { type: 'string' },
  },
})
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')
const scenario = await import(pathToFileURL(path.resolve(opt.scenario ?? path.join(here, 'scenario-gamepad.mjs'))).href)

const VIDEOS = Array.from({ length: 12 }, (_, i) => `fixture${String(i).padStart(4, '0')}`.slice(0, 11))

const HOME = `<!doctype html><html><head><meta charset="utf-8"><title>YouTube</title><style>
body { margin: 0; font: 14px Arial, sans-serif; }
#masthead-container { position: fixed; top: 0; left: 0; right: 0; height: 56px; background: #fff; z-index: 10; border-bottom: 1px solid #ddd; }
ytd-masthead { display: flex; align-items: center; height: 56px; padding: 0 16px; gap: 16px; }
ytd-masthead #center { flex: 1; display: flex; justify-content: center; }
ytd-masthead input#search { width: 400px; height: 32px; }
tp-yt-app-drawer#guide { position: fixed; top: 56px; left: 0; bottom: 0; width: 220px; display: flex; flex-direction: column; padding-top: 12px; }
tp-yt-app-drawer a { display: block; height: 40px; line-height: 40px; padding: 0 20px; color: #000; text-decoration: none; }
ytd-page-manager#page-manager { display: block; margin: 72px 0 0 240px; }
#chips { display: flex; gap: 12px; height: 32px; margin-bottom: 16px; }
#chips button { height: 32px; }
ytd-rich-grid-renderer { display: grid; grid-template-columns: repeat(3, 300px); gap: 24px 20px; }
ytd-rich-item-renderer { display: block; position: relative; height: 260px; }
ytd-rich-item-renderer a#thumbnail { display: block; height: 170px; background: #ccc; border-radius: 12px; }
ytd-rich-item-renderer .meta { display: flex; gap: 8px; margin-top: 8px; }
ytd-rich-item-renderer .meta a { flex: 1; color: #000; }
ytd-menu-renderer button { width: 32px; height: 32px; }
tp-yt-iron-dropdown { position: fixed; display: none; background: #fff; box-shadow: 0 4px 16px rgba(0,0,0,.3); border-radius: 12px; padding: 8px 0; z-index: 20; }
tp-yt-iron-dropdown.open { display: block; }
tp-yt-paper-item { display: block; height: 36px; line-height: 36px; padding: 0 16px; width: 200px; cursor: pointer; }
</style></head><body><ytd-app>
<div id="masthead-container"><ytd-masthead><div id="start"><button id="guide-button" aria-label="guide">≡</button></div><div id="center"><input id="search" name="search_query"></div><div id="end"><button>sign in</button></div></ytd-masthead></div>
<tp-yt-app-drawer id="guide">${['Home', 'Shorts', 'Subscriptions', 'You', 'History'].map((n) => `<a href="/feed/${n.toLowerCase()}">${n}</a>`).join('')}</tp-yt-app-drawer>
<ytd-page-manager id="page-manager"><ytd-browse page-subtype="home"><div id="chips">${['All', 'Music', 'Live', 'News'].map((n) => `<button>${n}</button>`).join('')}</div>
<ytd-rich-grid-renderer>${VIDEOS.map((v, i) => `<ytd-rich-item-renderer><a id="thumbnail" href="/watch?v=${v}"></a><div class="meta"><a href="/watch?v=${v}">Video ${i}</a><ytd-menu-renderer><button aria-label="Action menu" aria-haspopup="true">⋮</button></ytd-menu-renderer></div></ytd-rich-item-renderer>`).join('')}</ytd-rich-grid-renderer></ytd-browse></ytd-page-manager>
<ytd-popup-container><tp-yt-iron-dropdown><tp-yt-paper-listbox role="listbox"><tp-yt-paper-item role="option">Add to queue</tp-yt-paper-item><tp-yt-paper-item role="option">Save to Watch later</tp-yt-paper-item><tp-yt-paper-item role="option">Not interested</tp-yt-paper-item></tp-yt-paper-listbox></tp-yt-iron-dropdown></ytd-popup-container>
</ytd-app><script>
const dd = document.querySelector('tp-yt-iron-dropdown')
document.addEventListener('click', (e) => {
  const b = e.target.closest('ytd-menu-renderer button')
  if (b) { const r = b.getBoundingClientRect(); dd.style.left = r.left + 'px'; dd.style.top = r.bottom + 'px'; dd.classList.add('open'); e.preventDefault(); return }
  if (!e.target.closest('tp-yt-iron-dropdown')) dd.classList.remove('open')
  else if (e.target.closest('tp-yt-paper-item')) dd.classList.remove('open')
})
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dd.classList.remove('open') })
</script></body></html>`

const WATCH = `<!doctype html><html><head><meta charset="utf-8"><title>Fixture video - YouTube</title><style>
body { margin: 0; font: 14px Arial, sans-serif; }
ytd-watch-flexy { display: flex; gap: 24px; padding: 72px 24px 24px; }
#primary { flex: 1; }
#movie_player { display: block; position: relative; width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: 12px; outline: none; }
#movie_player video { width: 100%; height: 100%; }
#secondary { width: 360px; display: flex; flex-direction: column; gap: 12px; }
ytd-compact-video-renderer { display: block; height: 90px; background: #eee; border-radius: 8px; }
ytd-compact-video-renderer a { display: block; height: 100%; }
ytd-watch-metadata h1 { font-size: 20px; }
.comments { height: 2000px; }
</style></head><body><ytd-app><div id="masthead-container"><ytd-masthead></ytd-masthead></div><ytd-page-manager id="page-manager"><ytd-watch-flexy>
<div id="primary"><div id="player-container"><div id="movie_player" tabindex="-1"><video muted></video></div></div><ytd-watch-metadata><h1>Fixture video</h1><button>Like</button><button>Share</button></ytd-watch-metadata><div class="comments"></div></div>
<div id="secondary">${VIDEOS.slice(0, 5).map((v) => `<ytd-compact-video-renderer><a href="/watch?v=${v}"></a></ytd-compact-video-renderer>`).join('')}</div>
</ytd-watch-flexy></ytd-page-manager></ytd-app></body></html>`

const SITE = `<!doctype html><html><head><meta charset="utf-8"><title>Example</title></head><body style="margin:0;font:16px Arial"><h1>Example page</h1>${'<p>Lorem ipsum dolor sit amet.</p>'.repeat(200)}</body></html>`

const dir = opt.data ? path.resolve(opt.data) : fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-gamepad-'))
fs.mkdirSync(dir, { recursive: true })
const settings = { version: 2, windowMode: opt.mode, mainTheme: 'light', language: 'zh', proxy: { mode: 'direct', url: '' } }
if (opt.zoom) settings.zoom = Number(opt.zoom)
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ settings, windowState: {} }))
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ev = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => ({ error: String(e) }))
const env = { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir }
delete env.ELECTRON_RUN_AS_NODE
delete env.YTDC_PROXY
const app = await electron.launch({ args: ['.'], cwd: repo, env, timeout: 30000 })
const html = (body) => ({ status: 200, contentType: 'text/html; charset=utf-8', body })
await app.context().route('https://www.youtube.com/**', (route) => {
  const u = new URL(route.request().url())
  if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204, body: '' })
  return route.fulfill(html(u.pathname === '/watch' ? WATCH : HOME))
})
await app.context().route('https://example.com/**', (route) => route.fulfill(html(SITE)))

let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
}
try {
  const main = await app.firstWindow({ timeout: 30000 })
  for (let i = 0; i < 60; i++) {
    if (main.url().startsWith('https://www.youtube.com/') && (await ev(main, () => !!document.querySelector('ytd-rich-item-renderer')))) break
    await sleep(500)
  }
  const [w, h] = opt.size.split('x').map(Number)
  const mainWin = await app.browserWindow(main)
  await mainWin.evaluate((bw, s) => bw.setSize(s[0], s[1]), [w, h])
  await app.evaluate((_e, u) => globalThis.__ytdcPlayers().open(u, { reason: 'test' }), `https://www.youtube.com/watch?v=${VIDEOS[0]}`)
  let player = null
  for (let i = 0; i < 40; i++) {
    await sleep(500)
    player = app.windows().find((p) => p !== main && p.url().includes('/watch'))
    if (player && (await ev(player, () => !!document.getElementById('ytdc-player-header')))) break
  }
  if (!player) throw new Error('播放页没有打开')
  if (opt.mode === 'multi') await (await app.browserWindow(player)).evaluate((bw, s) => bw.setSize(s[0], s[1]), [w, h])
  await sleep(1500)
  const shot = async (name, page = player) => {
    if (opt.shots) await page.screenshot({ path: path.join(opt.shots, `${name}.png`) })
  }
  await scenario.run({ app, main, player, sleep, ev, check, shot, opt: { ...opt, browserUrl: 'https://example.com/' }, dataDir: dir })
  const log = path.join(dir, 'logs', 'main.log')
  if (fs.existsSync(log)) {
    const warns = fs.readFileSync(log, 'utf8').split('\n').filter((l) => /\[(warn|error)\]/.test(l))
    console.log(`main.log 告警 ${warns.length} 条`)
    for (const l of warns.slice(-20)) console.log('  ' + l)
  }
} finally {
  await app.close().catch(() => {})
  if (!opt.data) fs.rmSync(dir, { recursive: true, force: true })
}
console.log(failed ? `${failed} 项未通过` : '全部通过')
process.exitCode = failed ? 1 : 0

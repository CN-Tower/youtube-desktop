// 后台启动 Tube Desktop，从主界面打开一个视频到播放页，再把播放页交给场景脚本驱动（用法见同目录 SKILL.md）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: process.cwd() },
    url: { type: 'string', default: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    scenario: { type: 'string' },
    mode: { type: 'string', default: 'single' },
    theme: { type: 'string', default: 'light' },
    size: { type: 'string', default: '1200x800' },
    zoom: { type: 'string' },
    shots: { type: 'string' },
    data: { type: 'string' },
    settings: { type: 'string' },
  },
})

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')
const scenario = await import(pathToFileURL(path.resolve(opt.scenario ?? path.join(here, 'scenario-theater.mjs'))).href)

// 独立数据目录：不碰正在使用的实例和用户数据
const dir = opt.data ? path.resolve(opt.data) : fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-player-'))
fs.mkdirSync(dir, { recursive: true })
const configFile = path.join(dir, 'config.json')
if (!fs.existsSync(configFile)) {
  const settings = { version: 2, windowMode: opt.mode, mainTheme: opt.theme, language: 'zh' }
  if (opt.zoom) settings.zoom = Number(opt.zoom)
  // 其它设置项按 JSON 合并，如 --settings '{"adBlock":false}'
  if (opt.settings) Object.assign(settings, JSON.parse(opt.settings))
  fs.writeFileSync(configFile, JSON.stringify({ settings, windowState: {} }))
}
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ev = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => ({ error: String(e) }))
const [width, height] = opt.size.split('x').map(Number)

const app = await electron.launch({
  args: ['.'],
  cwd: repo,
  // 代理用 YTDC_PROXY 传入（不写进配置）；YTDC_INACTIVE 让窗口不抢前台、全部静音
  env: { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir },
  timeout: 30000,
})
let failed = 0
try {
  const main = await app.firstWindow({ timeout: 30000 })
  for (let i = 0; i < 120; i++) {
    if ((await ev(main, () => !!document.querySelector('ytd-app') && document.readyState !== 'loading')) === true) break
    if (i === 119) throw new Error('YouTube 页面 60s 内没有加载出来，检查 YTDC_PROXY')
    await sleep(500)
  }
  // 单窗口模式先定主窗口尺寸，播放视图铺满主窗口；多窗口模式在播放窗口出现后再定
  const mainWin = await app.browserWindow(main)
  if (opt.mode === 'single') await mainWin.evaluate((bw, s) => bw.setSize(s[0], s[1]), [width, height])
  // 走真实的视频拦截：主页面站内跳转到 /watch，交给播放页打开
  await main.evaluate((u) => { location.href = u }, opt.url).catch(() => {})
  let player = null
  for (let i = 0; i < 80; i++) {
    await sleep(500)
    // 多窗口是播放窗口，单窗口是主窗口上的 WebContentsView，Playwright 都列在 windows() 里
    player = app.windows().find((p) => p !== main && /\/(watch|shorts|live)/.test(p.url()))
    if (player && (await ev(player, () => !!document.getElementById('ytdc-player-header') && !!document.querySelector('#movie_player video'))) === true) break
  }
  if (!player) throw new Error('40s 内没有打开播放页')
  if (opt.mode === 'multi') {
    const pw = await app.browserWindow(player)
    await pw.evaluate((bw, s) => bw.setSize(s[0], s[1]), [width, height])
  }
  await sleep(3000)

  const check = (name, ok, detail) => {
    if (!ok) failed++
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
  }
  const shot = async (name) => {
    if (opt.shots) await player.screenshot({ path: path.join(opt.shots, `${name}.png`) })
  }
  const setSize = async (w, h) => {
    const win = opt.mode === 'multi' ? await app.browserWindow(player) : mainWin
    await win.evaluate((bw, s) => bw.setSize(s[0], s[1]), [w, h])
    await sleep(1500)
  }
  await scenario.run({ app, main, player, sleep, ev, check, shot, setSize, opt, dataDir: dir })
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

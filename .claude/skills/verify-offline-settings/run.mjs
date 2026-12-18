// 验证无网 / 连不上 YouTube 时，启动页和网络错误页上切换主题、语言是否立即生效（用法见同目录 SKILL.md）
// 三个场景各自使用独立的临时数据目录和代理服务：
//   fast — 不存在的代理端口（ERR_PROXY_CONNECTION_FAILED），快速失败
//   hang — 只接受连接、不响应的黑洞代理，启动页 10s 后超时显示错误页（docs 17.4 的无网场景）
//   boot — 2.5s 后断开的代理：在启动页等待 YouTube 期间切换主题和语言
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..') },
    only: { type: 'string' },
    keep: { type: 'boolean', default: false },
  },
})
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
}

async function launch(settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-offline-'))
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    settings: { version: 2, windowMode: 'single', mainTheme: 'light', language: 'zh', ...settings },
    windowState: {},
  }))
  const env = { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.YTDC_PROXY // 开发时的 YTDC_PROXY 会覆盖配置里的代理
  const app = await electron.launch({ args: ['.'], cwd: repo, env, timeout: 30000 })
  await app.firstWindow({ timeout: 30000 })
  const wcUrl = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getURL() ?? '')
  const state = () => app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0]?.webContents
    if (!wc) return {}
    const url = wc.getURL()
    const info = await wc.executeJavaScript(`({
      dark: document.documentElement.hasAttribute('dark'),
      lang: document.documentElement.lang,
      title: document.title,
      loading: !!document.getElementById('ytdc-loading'),
      settings: (() => { const h = document.getElementById('ytdc-settings-host'); return h ? h.style.display : null })(),
    })`)
    return { url, ...info }
  })
  // app.evaluate 的 pageFunction 第一个参数是 electron 模块，传入的 arg 是第二个参数
  const setSettings = (patch) => app.evaluate((_electron, p) => globalThis.__ytdcSetSettings(p), patch)
  const waitOffline = async (timeoutMs) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      const url = await wcUrl()
      if (url.includes('/offline.html?') && url.includes('code=')) return url
      await sleep(200)
    }
    return wcUrl()
  }
  const waitFor = async (pred, timeoutMs) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      const s = await state()
      if (pred(s)) return s
      await sleep(150)
    }
    return state()
  }
  const close = async () => {
    await app.close().catch(() => {})
    if (opt.keep) console.log(`  数据目录保留在 ${dir}`)
    else fs.rmSync(dir, { recursive: true, force: true })
  }
  return { app, setSettings, state, wcUrl, waitOffline, waitFor, close, dir }
}

/** 只接受连接、不响应（或者在 delayMs 后断开）的本地代理 */
async function startProxy(delayMs) {
  const sockets = new Set()
  const stats = { connections: 0 }
  const server = net.createServer((s) => {
    stats.connections++
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
    s.on('error', () => {})
    if (delayMs !== undefined) setTimeout(() => s.destroy(), delayMs)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}`
  const close = () => {
    server.close()
    for (const s of sockets) s.destroy()
  }
  return { url, stats, close }
}

async function scenarioFast() {
  console.log('--- fast：代理端口不可达（快速失败）---')
  const ctx = await launch({ proxy: { mode: 'custom', url: 'http://127.0.0.1:1' } })
  try {
    await ctx.waitOffline(8000)
    let s = await ctx.state()
    check('快速失败显示网络错误页', s.url.includes('code=') && !s.loading, { dark: s.dark, lang: s.lang })
    check('初始主题浅色', s.dark === false)
    // 打开设置 modal（closed shadow DOM，用主进程 push 打开）
    await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('settings:open', { tab: 'window' }))
    await sleep(600)

    const t0 = Date.now()
    await ctx.setSettings({ mainTheme: 'dark' })
    s = await ctx.waitFor((x) => x.dark === true, 2500)
    check('错误页切换为深色（2.5s 内）', s.dark === true, { ms: Date.now() - t0, url: s.url.slice(0, 90) })
    check('重新加载后设置 modal 仍打开', s.settings === 'block')
    check('错误页查询参数保留', s.url.includes('code=-130') || s.url.includes('code=-102'), s.url.slice(s.url.indexOf('?')))

    await ctx.setSettings({ mainTheme: 'light' })
    s = await ctx.waitFor((x) => x.dark === false, 2500)
    check('错误页切回浅色', s.dark === false)

    const tLang = Date.now()
    await ctx.setSettings({ language: 'en' })
    s = await ctx.waitFor((x) => x.lang === 'en', 2500)
    check('错误页切换语言为英文（2.5s 内）', s.lang === 'en' && /connect to YouTube/.test(s.title), { ms: Date.now() - tLang, title: s.title })
    check('重新加载后设置 modal 仍打开（语言）', s.settings === 'block')
  } finally {
    await ctx.close()
  }
}

async function scenarioHang() {
  console.log('--- hang：连接挂起（10s 超时后才显示错误页）---')
  const proxy = await startProxy()
  const ctx = await launch({ proxy: { mode: 'custom', url: proxy.url } })
  try {
    // 启动页：只读 URL，导航 pending 时不要 executeJavaScript（会挂到导航结束）
    const bootStart = Date.now()
    while (Date.now() - bootStart < 5000) {
      if ((await ctx.wcUrl()).includes('state=loading')) break
      await sleep(100)
    }
    check('启动页出现', (await ctx.wcUrl()).includes('state=loading'))

    const offlineStart = Date.now()
    const url = await ctx.waitOffline(15000)
    const offlineMs = Date.now() - offlineStart
    check('约 10s 超时后显示网络错误页', url.includes('code=TIMEOUT'), { ms: offlineMs, query: url.slice(url.indexOf('?')) })
    let s = await ctx.state()
    check('错误页初始浅色中文', s.dark === false && s.lang === 'zh-CN', { dark: s.dark, lang: s.lang })

    const t0 = Date.now()
    await ctx.setSettings({ mainTheme: 'dark' })
    s = await ctx.waitFor((x) => x.dark === true, 2500)
    check('挂起网络下错误页切深色（2.5s 内，不会重新等 10s）', s.dark === true, { ms: Date.now() - t0 })

    const tLang = Date.now()
    await ctx.setSettings({ language: 'en' })
    s = await ctx.waitFor((x) => x.lang === 'en', 2500)
    check('挂起网络下错误页切英文（2.5s 内）', s.lang === 'en', { ms: Date.now() - tLang, title: s.title })
    check('切语言后错误页查询参数保留', s.url.includes('code=TIMEOUT'))
  } finally {
    await ctx.close()
    proxy.close()
  }
}

async function scenarioBoot() {
  console.log('--- boot：还在启动页等 YouTube 响应时切换设置 ---')
  const proxy = await startProxy(2500) // 每次连接 2.5s 后断开
  const ctx = await launch({ proxy: { mode: 'custom', url: proxy.url } })
  try {
    const start = Date.now()
    while (Date.now() - start < 5000) {
      if ((await ctx.wcUrl()).includes('state=loading')) break
      await sleep(100)
    }
    check('停在启动页', (await ctx.wcUrl()).includes('state=loading'))
    const before = proxy.stats.connections
    await ctx.setSettings({ mainTheme: 'dark' })
    await sleep(200)
    await ctx.setSettings({ language: 'en' })
    await sleep(300)
    check('切换后重新请求了 targetUrl（连接数增加）', proxy.stats.connections > before, { before, after: proxy.stats.connections })

    const url = await ctx.waitOffline(12000)
    check('启动页之后正常显示错误页', url.includes('code='), url.slice(url.indexOf('?')).slice(0, 80))
    const s = await ctx.state()
    check('启动页期间的切换在错误页上生效（深色 + 英文）', s.dark === true && s.lang === 'en', { dark: s.dark, lang: s.lang, title: s.title })
  } finally {
    await ctx.close()
    proxy.close()
  }
}

const scenarios = { fast: scenarioFast, hang: scenarioHang, boot: scenarioBoot }
const names = opt.only ? opt.only.split(',') : ['fast', 'hang', 'boot']
for (const name of names) {
  const fn = scenarios[name]
  if (!fn) throw new Error(`未知场景：${name}`)
  await fn()
}
console.log(failed ? `${failed} 项未通过` : '全部通过')
process.exitCode = failed ? 1 : 0

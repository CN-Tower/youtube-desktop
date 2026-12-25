// 驱动 Tube Desktop 主窗口，在多个窗口宽度下测量 YouTube 页面布局（用法见同目录 SKILL.md）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: process.cwd() },
    url: { type: 'string', default: 'https://www.youtube.com/' },
    widths: { type: 'string', default: '1000,1200,1500,1800' },
    height: { type: 'string', default: '900' },
    measure: { type: 'string' },
    hook: { type: 'string' },
    warm: { type: 'boolean', default: false },
    zoom: { type: 'string' },
    shots: { type: 'string' },
    data: { type: 'string' },
    keep: { type: 'boolean', default: false },
    theme: { type: 'string', default: 'light' },
    block: { type: 'string' },
  },
})

// fileURLToPath 而不是 URL.pathname：Windows 上 pathname 是 /d:/...，拼出来的路径无效
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')
const { measure } = await import(pathToFileURL(path.resolve(opt.measure ?? path.join(here, 'measure-home-grid.mjs'))).href)

// 独立数据目录：不碰正在使用的实例和用户数据
const dir = opt.data ? path.resolve(opt.data) : fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-probe-'))
fs.mkdirSync(dir, { recursive: true })
const configFile = path.join(dir, 'config.json')
if (!fs.existsSync(configFile)) {
  const settings = { version: 2, windowMode: 'single', mainTheme: opt.theme, language: 'zh' }
  if (opt.zoom) settings.zoom = Number(opt.zoom)
  fs.writeFileSync(configFile, JSON.stringify({ settings, windowState: {} }))
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ev = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => ({ error: String(e) }))

const app = await electron.launch({
  args: ['.'],
  cwd: repo,
  // 代理用 YTDC_PROXY 传入（不写进配置）；YTDC_INACTIVE 让窗口不抢前台、全部静音
  env: { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir },
  timeout: 30000,
})
try {
  const main = await app.firstWindow({ timeout: 30000 })
  const win = await app.browserWindow(main)
  const setWidth = (w) => win.evaluate((bw, size) => bw.setSize(size[0], size[1]), [w, Number(opt.height)])
  const waitApp = async () => {
    for (let i = 0; i < 120; i++) {
      if ((await ev(main, () => !!document.querySelector('ytd-app') && document.readyState !== 'loading')) === true) return
      await sleep(500)
    }
    throw new Error('YouTube 页面 60s 内没有加载出来，检查 YTDC_PROXY')
  }
  await waitApp()

  if (opt.warm) {
    // 未登录且没有观看记录时，首页不给推荐（只有"试试搜索"提示）。用隐藏窗口在同一分区看几个视频
    console.error('[probe] 预热观看记录，约 1 分钟…')
    await app.evaluate(async ({ BrowserWindow }) => {
      const w = new BrowserWindow({ show: false, webPreferences: { partition: 'persist:youtube', sandbox: true, contextIsolation: true } })
      w.webContents.setAudioMuted(true)
      for (const id of ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk']) {
        await w.loadURL('https://www.youtube.com/watch?v=' + id).catch(() => {})
        await new Promise((r) => setTimeout(r, 20000))
      }
      w.destroy()
    })
  }

  if (opt.hook) {
    // 会话 preload 在页面脚本之前执行：用来在写正式代码前验证主世界 hook
    const filePath = path.resolve(opt.hook)
    await app.evaluate(({ session }, p) => {
      session.fromPartition('persist:youtube').registerPreloadScript({ type: 'frame', id: 'ytdc-probe-hook', filePath: p })
    }, filePath)
  }

  if (opt.block) {
    // 挡住匹配的请求（如 YouTube 主脚本），页面停在加载中的状态（骨架 masthead 等），方便测量
    const urls = opt.block.split(',')
    await win.evaluate(async (bw, list) => {
      const d = bw.webContents.debugger
      if (!d.isAttached()) d.attach('1.3')
      await d.sendCommand('Network.enable')
      await d.sendCommand('Network.setBlockedURLs', { urls: list })
    }, urls)
  }

  await setWidth(Number(opt.widths.split(',')[0]))
  // loadURL 遇到 YouTube 自己的跳转会以 ERR_ABORTED (-3) 拒绝，忽略即可
  await win.evaluate((bw, u) => bw.webContents.loadURL(u).catch(() => {}), opt.url)
  await waitApp()
  await sleep(3000)

  if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true })
  for (const w of opt.widths.split(',').map(Number)) {
    await setWidth(w)
    // YouTube 的 ResizeObserver 有节流，等它排完再量
    await sleep(1800)
    const result = await ev(main, measure)
    console.log(JSON.stringify({ width: w, ...result }))
    if (opt.shots) await main.screenshot({ path: path.join(opt.shots, `w${w}.png`) })
  }
} finally {
  await app.close().catch(() => {})
  if (!opt.data && !opt.keep) fs.rmSync(dir, { recursive: true, force: true })
}

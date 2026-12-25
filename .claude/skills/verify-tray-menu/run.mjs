// 验证托盘菜单：菜单项和三种语言的文案、数据目录 / 日志目录、刷新、重启客户端（用法见同目录 SKILL.md）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = path.dirname(fileURLToPath(import.meta.url))
const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: path.resolve(here, '../../..') },
    keep: { type: 'boolean', default: false },
  },
})
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')

const EXPECTED = {
  zh: ['显示主界面', '刷新', '---', '数据目录', '日志目录', '---', '重启客户端', '退出客户端'],
  en: ['Show main window', 'Reload', '---', 'Data folder', 'Logs folder', '---', 'Restart client', 'Quit client'],
  'zh-TW': ['顯示主介面', '重新整理', '---', '資料目錄', '記錄檔目錄', '---', '重新啟動用戶端', '結束用戶端'],
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-tray-'))
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ settings: { version: 2, windowMode: 'single', language: 'zh' }, windowState: {} }))
const env = { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir }
delete env.ELECTRON_RUN_AS_NODE
// Playwright 把自己的 `-r loader.js` 放在最前面，这里的 `-r hook.cjs` 紧接着加载，都在主进程入口之前
const app = await electron.launch({ args: ['-r', path.join(here, 'hook.cjs'), '.'], cwd: repo, env, timeout: 30000 })

// 取当前的托盘菜单：macOS 模拟右键（菜单在弹出时生成），其它平台取最后一次 setContextMenu 的菜单
const menu = () =>
  app.evaluate(() => {
    const t = globalThis.__trayProbe
    if (process.platform === 'darwin') t.trays[0].emit('right-click')
    return t.menus.at(-1).items.map((i) => (i.type === 'separator' ? '---' : i.label))
  })
const click = (label) =>
  app.evaluate((_electron, l) => {
    const item = globalThis.__trayProbe.menus.at(-1).items.find((i) => i.label === l)
    if (!item) throw new Error(`no tray item ${l}`)
    item.click()
  }, label)
const mainWin = (fn, arg) => app.evaluate(({ BrowserWindow }, a) => new Function('win', 'arg', `return (${a.fn})(win, arg)`)(BrowserWindow.getAllWindows()[0], a.arg), { fn: fn.toString(), arg })

try {
  await app.firstWindow({ timeout: 30000 })
  // 等主界面加载到 YouTube（没有代理时停在本地错误页，刷新项仍然能验证"重新加载"）
  for (let i = 0; i < 100; i++) {
    if ((await mainWin((win) => win.webContents.getURL())).startsWith('https://www.youtube.com/')) break
    await sleep(300)
  }
  await sleep(1500)

  check('tray created once', (await app.evaluate(() => globalThis.__trayProbe.trays.length)) === 1)
  const zh = await menu()
  check('zh menu', JSON.stringify(zh) === JSON.stringify(EXPECTED.zh), zh)

  // 数据目录 / 日志目录：YTDC_USER_DATA 和它下面的 logs（macOS 的临时目录可能是 /private/var 的软链）
  await click(EXPECTED.zh[3])
  await click(EXPECTED.zh[4])
  await sleep(300)
  const opened = await app.evaluate(() => globalThis.__trayProbe.opened)
  const roots = [dir, fs.realpathSync(dir)]
  check('open data folder', roots.includes(opened[0]), opened[0])
  check('open logs folder', roots.some((r) => opened[1] === path.join(r, 'logs')), opened[1])

  // 刷新：先把主窗口藏起来并在页面里留标记，点击后窗口应重新显示、标记应随重新加载消失
  await mainWin((win) => {
    win.hide()
    globalThis.__trayProbe.loads = 0
    win.webContents.on('did-start-loading', () => globalThis.__trayProbe.loads++)
    return win.webContents.executeJavaScript('window.__ytdcTrayMark = 1')
  })
  await click(EXPECTED.zh[1])
  await sleep(3000)
  const after = await mainWin(async (win) => ({
    visible: win.isVisible(),
    loads: globalThis.__trayProbe.loads,
    mark: await win.webContents.executeJavaScript('window.__ytdcTrayMark ?? null'),
    url: win.webContents.getURL(),
  }))
  check('reload shows main window', after.visible, after)
  check('reload reloads main page', after.loads >= 1 && after.mark === null, after)

  // 重启客户端：没有下载进行中时不弹确认，直接 relaunch + exit(0)
  await click(EXPECTED.zh[6])
  await sleep(500)
  const r = await app.evaluate(() => ({ relaunch: globalThis.__trayProbe.relaunch, exit: globalThis.__trayProbe.exit }))
  check('restart relaunches and exits 0', r.relaunch === 1 && r.exit.length === 1 && r.exit[0] === 0, r)

  // 切换语言后文案跟随（__ytdcSetSettings 只在未打包时暴露）
  for (const lang of ['en', 'zh-TW']) {
    await app.evaluate((_electron, l) => globalThis.__ytdcSetSettings({ language: l }), lang)
    await sleep(1500)
    const items = await menu()
    check(`${lang} menu`, JSON.stringify(items) === JSON.stringify(EXPECTED[lang]), items)
  }

  const logText = fs.readFileSync(path.join(dir, 'logs', 'main.log'), 'utf8')
  check('log has tray restart line', logText.includes('[app] restart requested from tray'))
  const warns = logText.split('\n').filter((l) => /\[(error|warn)\]/.test(l) && /\[(tray|app)\]/.test(l))
  check('no [tray] / [app] warnings', warns.length === 0, warns)
} finally {
  await app.close().catch(() => {})
  if (opt.keep) console.log(`  数据目录保留在 ${dir}`)
  else fs.rmSync(dir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)

// 验证增量更新提示：设置按钮小红点、popover 自动弹出 / 定位 / 关闭、设置"关于"小红点（用法见同目录 SKILL.md）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createRequire } from 'node:module'

const { values: opt } = parseArgs({
  options: {
    repo: { type: 'string', default: process.cwd() },
    theme: { type: 'string', default: 'light' },
    shots: { type: 'string' },
  },
})
const repo = path.resolve(opt.repo)
const require = createRequire(path.join(repo, 'package.json'))
const { _electron: electron } = require('playwright')
const theme = opt.theme
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true })
const shot = async (page, name, clip) => {
  if (opt.shots) await page.screenshot({ path: path.join(opt.shots, `${theme}-${name}.png`), clip })
}

// 独立数据目录：不碰正在使用的实例和用户数据
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytdc-patch-'))
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ settings: { version: 2, windowMode: 'single', mainTheme: theme, language: 'zh' }, windowState: {} }))
// 预置"已就绪"：version 指向不是正在运行的版本，并且增量包文件在
fs.mkdirSync(path.join(dir, 'Resource'))
fs.writeFileSync(path.join(dir, 'Resource', 'version'), '9.9.9')
fs.writeFileSync(path.join(dir, 'Resource', 'app-9.9.9.asar'), '')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`)
}

const app = await electron.launch({
  args: ['.'],
  cwd: repo,
  // 开发环境只有设了 YTDC_PATCH_URL 才启用增量更新；指向一个连不上的地址，检查失败不影响预置的就绪状态
  env: { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir, YTDC_PATCH_URL: 'http://127.0.0.1:9/update.json' },
  timeout: 30000,
})
try {
  const main = await app.firstWindow({ timeout: 30000 })
  for (let i = 0; i < 120; i++) {
    const ok = await main.evaluate(() => !!document.querySelector('ytd-masthead #ytdc-nav')).catch(() => false)
    if (ok) break
    if (i === 119) throw new Error('masthead 60s 内没有出现，检查 YTDC_PROXY')
    await sleep(500)
  }
  await sleep(1500)
  const mainWin = await app.browserWindow(main)
  await mainWin.evaluate((bw) => bw.setSize(1200, 800))
  await sleep(800)
  const push = (s) => mainWin.evaluate((bw, s) => bw.webContents.send('patch:status', s), s)
  // 设置 modal 在 closed Shadow DOM 里，page.evaluate 读不到；CDP 的 DOM 树能穿透，用来检查顶部的"重启更新"
  const cdp = await main.context().newCDPSession(main)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const findNode = (node, pred) => {
    if (pred(node)) return node
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
      const hit = findNode(child, pred)
      if (hit) return hit
    }
    return null
  }
  const textOf = (n) => (n.nodeType === 3 ? n.nodeValue : (n.children ?? []).map(textOf).join(''))
  const headUpdateButton = async () => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    const btn = findNode(root, (n) => (n.attributes ?? []).some((a) => a.includes('head-update')))
    if (!btn) return null
    const path = findNode(btn, (n) => n.localName === 'path')
    const head = findNode(root, (n) => n.localName === 'header' && (n.attributes ?? []).some((a) => a === 'head'))
    const center = async (nodeId) => {
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId })
      return (model.content[0] + model.content[4]) / 2
    }
    const [btnCenter, headCenter] = await Promise.all([center(btn.nodeId), center(head.nodeId)])
    const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', { nodeId: btn.nodeId })
    const style = Object.fromEntries(computedStyle.map((s) => [s.name, s.value]))
    return {
      text: textOf(btn).trim(),
      icon: path?.attributes?.[path.attributes.indexOf('d') + 1] === 'M16 18v2H8v-2h8zm-4-14l-6 6h4v6h4v-6h4l-6-6z',
      offset: Math.round(btnCenter - headCenter),
      bg: style['background-color'],
      borderWidth: style['border-top-width'],
      borderColor: style['border-top-color'],
      textColor: style.color,
    }
  }
  const state = () =>
    main.evaluate(() => {
      const btn = document.querySelector('#ytdc-nav [data-action="settings"]')
      const tip = document.getElementById('ytdc-update-tip')
      const b = btn.getBoundingClientRect()
      const t = tip.getBoundingClientRect()
      const dot = getComputedStyle(btn, '::after')
      return {
        updateBtn: !!document.querySelector('[data-action="update"]'),
        navButtons: document.querySelectorAll('#ytdc-nav button').length,
        hasDot: btn.classList.contains('ytdc-has-update') && dot.content !== 'none' && dot.backgroundColor,
        desc: btn.getAttribute('aria-description'),
        open: tip.matches(':popover-open'),
        text: tip.querySelector('p').textContent,
        btnCenter: Math.round(b.left + b.width / 2),
        tipCenter: Math.round(t.left + t.width / 2),
        gap: Math.round(t.top - b.bottom),
        restartBg: getComputedStyle(tip.querySelector('.ytdc-primary')).backgroundColor,
        restartColor: getComputedStyle(tip.querySelector('.ytdc-primary')).color,
      }
    })

  // 1. 页面加载时已就绪：只显示小红点，不弹出
  let s = await state()
  check('header 没有更新按钮', !s.updateBtn, s)
  check('加载时已就绪：设置按钮有小红点', !!s.hasDot && s.desc === '新版本已就绪', s)
  check('加载时已就绪：不自动弹出', !s.open, s)
  await shot(main, '1-loaded', { x: 0, y: 0, width: 700, height: 200 })

  // 2. 发现新版本（主进程推送）：自动弹出，文案带版本号，在设置按钮正下方
  await push({ ready: true, version: '9.9.10' })
  await sleep(500)
  s = await state()
  check('推送就绪：自动弹出', s.open, s)
  check('文案带版本号', s.text === '新版本(v9.9.10)已就绪，重启生效', s.text)
  check('popover 水平居中在设置按钮下方', Math.abs(s.btnCenter - s.tipCenter) <= 1 && s.gap >= 8 && s.gap <= 12, s)
  const primaryBg = theme === 'dark' ? 'rgb(255, 77, 104)' : 'rgb(255, 0, 51)'
  check('“重启”按钮用主色', s.restartBg === primaryBg && s.restartColor === 'rgb(255, 255, 255)', s)
  await shot(main, '2-popover', { x: 0, y: 0, width: 700, height: 260 })

  // 3. 点其它位置关闭；小红点保留
  await main.mouse.click(900, 500)
  await sleep(300)
  s = await state()
  check('点其它位置：关闭 popover，小红点保留', !s.open && !!s.hasDot, s)

  // 4. popover 打开时点设置按钮：popover 关闭，设置打开
  await push({ ready: true, version: '9.9.10' })
  await sleep(300)
  await main.click('#ytdc-nav [data-action="settings"]')
  await sleep(800)
  s = await state()
  const modalOpen = await main.evaluate(() => document.getElementById('ytdc-settings-host')?.style.display !== 'none')
  check('点设置按钮：popover 关闭、设置打开', !s.open && modalOpen, { open: s.open, modalOpen })
  const headBtn = await headUpdateButton()
  check(
    '设置弹窗顶部居中显示空心主色的带版本号和升级图标的"重启更新"按钮',
    /^重启更新\(v\d+\.\d+\.\d+\)$/.test(headBtn?.text ?? '') &&
      headBtn.icon &&
      Math.abs(headBtn.offset) <= 1 &&
      headBtn.bg === 'rgba(0, 0, 0, 0)' &&
      headBtn.borderWidth === '1px' &&
      headBtn.borderColor === (theme === 'dark' ? 'rgb(255, 77, 104)' : 'rgb(255, 0, 51)') &&
      headBtn.textColor === (theme === 'dark' ? 'rgb(255, 77, 104)' : 'rgb(255, 0, 51)'),
    headBtn,
  )

  // 5. 设置打开着时推送：不弹出
  await push({ ready: true, version: '9.9.11' })
  await sleep(400)
  s = await state()
  check('设置打开时推送：不弹出', !s.open, s)
  await mainWin.evaluate((bw) => bw.webContents.send('settings:open', { tab: 'general' }))
  await sleep(600)
  await shot(main, '3-settings-general')
  await mainWin.evaluate((bw) => bw.webContents.send('settings:open', { tab: 'about' }))
  await sleep(600)
  await shot(main, '4-settings-about')
  // "关于"卡片：再推一条全量更新状态（版本号下面两行状态），再看窄窗口下右侧按钮
  await mainWin.evaluate((bw) => bw.webContents.send('update:status', { state: 'not-available' }))
  await sleep(400)
  await shot(main, '4b-settings-about-two-status')
  await mainWin.evaluate((bw) => bw.setSize(800, 700))
  await sleep(900)
  await shot(main, '4c-settings-about-narrow')
  await mainWin.evaluate((bw) => bw.setSize(1200, 800))
  await sleep(900)
  await main.keyboard.press('Escape')
  await sleep(400)

  // 6. 撤回（ready: false）：小红点和 popover 都消失
  await push({ ready: true, version: '9.9.12' })
  await sleep(300)
  // 打开设置会重新读 app:patch-status，先删掉预置的增量包，主进程的状态才和推送一致
  fs.rmSync(path.join(dir, 'Resource', 'app-9.9.9.asar'), { force: true })
  await push({ ready: false })
  await sleep(300)
  s = await state()
  check('撤回：小红点消失、popover 关闭', !s.hasDot && !s.open && s.desc === null, s)
  await mainWin.evaluate((bw) => bw.webContents.send('settings:open', { tab: 'about' }))
  await sleep(600)
  await shot(main, '5-settings-about-cleared')
  check('撤回：设置弹窗顶部的"重启更新"按钮消失', (await headUpdateButton()) === null)
} finally {
  await app.close().catch(() => {})
  fs.rmSync(dir, { recursive: true, force: true })
}
console.log(failed ? `${failed} 项未通过` : '全部通过')
process.exitCode = failed ? 1 : 0

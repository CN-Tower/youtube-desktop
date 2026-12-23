// 老板键的验证场景（specs/2026-12-15-boss-key.md 第 6 节）：隐藏 / 显示窗口、隐藏时暂停播放、显示后继续，
// 用户自己暂停的保持暂停，隐藏期间从别的入口叫回来也恢复播放，主界面 Shorts 也暂停。
// 默认不按真实的全局快捷键：未打包时主进程挂了 globalThis.__ytdcBossKey，用 app.evaluate 调用。
// YTDC_BOSS_REAL_KEY=1（仅 macOS，终端要有"辅助功能"权限）改用 osascript 发真实的 ⌃⇧V，连全局快捷键注册一起验证
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export async function run({ app, main, player, sleep, ev, check, opt, dataDir }) {
  const realKey = process.env.YTDC_BOSS_REAL_KEY === '1'
  const toggle = async () => {
    if (!realKey) return app.evaluate(() => globalThis.__ytdcBossKey())
    execFileSync('osascript', ['-e', 'tell application "System Events" to keystroke "v" using {control down, shift down}'])
  }
  if (realKey) console.log('用真实按键 ⌃⇧V 触发')
  const windows = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ id: w.id, visible: w.isVisible() })))
  const video = (page, sel) =>
    ev(page, (s) => {
      const v = document.querySelector(s)
      return v ? { paused: v.paused, t: Math.round(v.currentTime * 10) / 10 } : null
    }, sel)
  /** 1.5s 内 currentTime 前进了才算在播放，只看 paused 会被 YouTube 起播阶段的状态骗到 */
  const advancing = async (page, sel) => {
    const a = await video(page, sel)
    await sleep(1500)
    const b = await video(page, sel)
    return { playing: !!a && !!b && !b.paused && b.t > a.t, a, b }
  }
  const play = (page, sel) => ev(page, (s) => document.querySelector(s)?.play().then(() => true, () => false), sel)
  const pause = (page, sel) => ev(page, (s) => document.querySelector(s)?.pause(), sel)
  const PV = '#movie_player video'

  // 0. 快捷键注册结果（被其它实例或应用占用时注册失败，但 __ytdcBossKey 仍可用，后面照样验证）
  const logFile = path.join(dataDir, 'logs', 'main.log')
  const logText = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '')
  check('全局快捷键 Control+Shift+V 已注册', /\[boss\] shortcut Control\+Shift\+V registered/.test(logText()))
  check('未打包时挂了 __ytdcBossKey', (await app.evaluate(() => typeof globalThis.__ytdcBossKey)) === 'function')

  // 1. 播放中按老板键：全部窗口隐藏，视频暂停
  await play(player, PV)
  await sleep(1500)
  let s = await advancing(player, PV)
  check('前提：播放页正在播放', s.playing, s)
  const before = await windows()
  const shown = before.filter((w) => w.visible).map((w) => w.id)
  await toggle()
  await sleep(1000)
  let ws = await windows()
  check('隐藏：之前显示的窗口全部隐藏', shown.length > 0 && ws.every((w) => !w.visible), { before, after: ws })
  let v = await video(player, PV)
  check('隐藏：视频暂停', v?.paused === true, v)
  await sleep(2000)
  s = await advancing(player, PV)
  check('隐藏期间：视频没有继续播放', !s.playing && s.b?.paused === true, s)

  // 2. 再按一次：窗口恢复，视频继续
  await toggle()
  await sleep(1500)
  ws = await windows()
  check('显示：之前显示的窗口全部恢复', shown.every((id) => ws.find((w) => w.id === id)?.visible), ws)
  s = await advancing(player, PV)
  check('显示：视频继续播放', s.playing, s)

  // 3. 用户自己暂停的：隐藏再显示后保持暂停
  await pause(player, PV)
  await sleep(500)
  await toggle()
  await sleep(1000)
  await toggle()
  await sleep(1500)
  v = await video(player, PV)
  check('用户暂停的视频：显示后保持暂停', v?.paused === true, v)

  // 4. 隐藏期间从别的入口叫回来（托盘、Dock、⌘Tab）：窗口获得焦点即恢复，视频继续。
  // 真实路径是系统激活应用并聚焦窗口；为了不抢前台，这里显示窗口后直接发 browser-window-focus
  await play(player, PV)
  await sleep(1500)
  await toggle()
  await sleep(1000)
  v = await video(player, PV)
  check('前提：再次隐藏后视频暂停', v?.paused === true, v)
  const mainId = await (await app.browserWindow(main)).evaluate((bw) => bw.id)
  await app.evaluate(({ app: a, BrowserWindow }, id) => {
    if (process.platform === 'darwin') a.show()
    const w = BrowserWindow.fromId(id)
    w.showInactive()
    a.emit('browser-window-focus', {}, w)
  }, mainId)
  await sleep(1500)
  ws = await windows()
  check('别的入口叫回来：被隐藏的窗口全部恢复', shown.every((id) => ws.find((w) => w.id === id)?.visible), ws)
  s = await advancing(player, PV)
  check('别的入口叫回来：视频继续播放', s.playing, s)
  check('别的入口叫回来：写了日志', /\[boss\] app brought back while hidden/.test(logText()))

  // 4b. 主窗口隐藏到托盘、没有看得见的窗口时按老板键：显示主窗口（和点托盘图标一样），不进入隐藏状态。
  // 把全部窗口 hide() 模拟"关闭主窗口时隐藏到托盘"（多窗口模式下播放窗口也一起藏起来）
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.hide() })
  await sleep(500)
  await toggle()
  await sleep(1000)
  ws = await windows()
  check('托盘里按老板键：主窗口显示出来', ws.find((w) => w.id === mainId)?.visible === true, ws)
  check('托盘里按老板键：写了日志', /\[boss\] no window shown, showing main window/.test(logText()))
  // 没有进入隐藏状态：再按一次是正常的隐藏
  await toggle()
  await sleep(1000)
  ws = await windows()
  check('之后再按：正常隐藏主窗口', ws.find((w) => w.id === mainId)?.visible === false, ws)
  await toggle()
  await sleep(1000)
  // 把 4b 藏起来的其它窗口放回来，后面的步骤还要用播放页
  await app.evaluate(({ BrowserWindow }, ids) => {
    for (const w of BrowserWindow.getAllWindows()) if (ids.includes(w.id) && !w.isVisible()) w.showInactive()
  }, shown)
  await sleep(1000)
  ws = await windows()
  check('4b 结束：窗口恢复到之前的状态', shown.every((id) => ws.find((w) => w.id === id)?.visible), ws)

  // 5. 单窗口模式：被内置浏览器页盖住（docs 9.3）和老板键两个暂停原因叠加，全部解除后才继续
  if (opt.mode === 'single') {
    await ev(player, () => window.open('https://example.com/'))
    let shell = null
    for (let i = 0; i < 20 && !shell; i++) {
      await sleep(500)
      shell = app.windows().find((p) => p.url().endsWith('/browser.html'))
    }
    await sleep(1000)
    v = await video(player, PV)
    check('浏览器页盖住：视频暂停（前提）', !!shell && v?.paused === true, { shell: !!shell, v })
    await toggle()
    await sleep(1000)
    await toggle()
    await sleep(1500)
    v = await video(player, PV)
    check('浏览器页还盖着：老板键显示后仍暂停', v?.paused === true, v)
    if (shell) await shell.click('.ytdc-bh-close').catch(() => {})
    await sleep(1500)
    s = await advancing(player, PV)
    check('关闭浏览器页：视频继续播放', s.playing, s)
  }

  // 6. 主界面的 Shorts：隐藏时暂停、显示后继续。先停掉播放页，主界面找一个 Shorts 打开
  await pause(player, PV)
  const shorts = await ev(main, () => document.querySelector('a[href^="/shorts/"]')?.href ?? null)
  if (!shorts || typeof shorts !== 'string') {
    console.log('SKIP 主界面 Shorts：首页没有 Shorts 链接')
    return
  }
  await main.evaluate((u) => { location.href = u }, shorts).catch(() => {})
  const SV = '#shorts-player video'
  let ready = false
  for (let i = 0; i < 30 && !ready; i++) {
    await sleep(500)
    ready = (await ev(main, (s2) => !!document.querySelector(s2) && location.pathname.startsWith('/shorts/'), SV)) === true
  }
  if (!ready) {
    console.log('SKIP 主界面 Shorts：15s 内没有出现 Shorts 播放器')
    return
  }
  await play(main, SV)
  await sleep(1500)
  s = await advancing(main, SV)
  if (!s.playing) {
    console.log('SKIP 主界面 Shorts：Shorts 没有开始播放', JSON.stringify(s))
    return
  }
  await toggle()
  await sleep(1000)
  v = await video(main, SV)
  check('主界面 Shorts：隐藏时暂停', v?.paused === true, v)
  await toggle()
  await sleep(1500)
  s = await advancing(main, SV)
  check('主界面 Shorts：显示后继续', s.playing, s)
}

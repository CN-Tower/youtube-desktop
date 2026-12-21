// 老板键设置的验证场景（specs/2026-12-15-boss-key.md 9.7）：开关、自定义组合键、不能用的组合键、被占用、
// 在设置 modal 里录制组合键（Esc 取消、拒绝后重试、录到后保存）。
// 改设置用未打包时才有的 globalThis.__ytdcSetSettings（和 settings:set 同一个函数，含注册前检查）；
// 录制用 __ytdcBossKeyRecord（相当于点"修改"），按键用 webContents.sendInputEvent，会经过 before-input-event。
// 设置 modal 在 closed Shadow DOM 里读不到，界面用截图看（--shots），结果看注册状态和 config.json
import fs from 'node:fs'
import path from 'node:path'

export async function run({ app, main, sleep, ev, check, shot, opt, dataDir }) {
  const mainWin = await app.browserWindow(main)
  const isRegistered = (acc) => app.evaluate(({ globalShortcut }, a) => globalShortcut.isRegistered(a), acc)
  const setSettings = (patch) => app.evaluate((_e, p) => globalThis.__ytdcSetSettings(p), patch)
  const record = (on) => app.evaluate((_e, v) => globalThis.__ytdcBossKeyRecord(v), on)
  const saved = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8')).settings.bossKey
  const press = async (keyCode, modifiers = []) => {
    await mainWin.evaluate((bw, k) => {
      bw.webContents.sendInputEvent({ type: 'keyDown', ...k })
      bw.webContents.sendInputEvent({ type: 'keyUp', ...k })
    }, { keyCode, modifiers })
    await sleep(400)
  }
  // 截图用主页面截：设置 modal 挂在主页面上
  const snap = async (name) => {
    if (opt.shots) await main.screenshot({ path: path.join(opt.shots, `${name}.png`) })
  }
  void shot

  // 0. 默认：打开，Control+Shift+V
  check('默认注册 Control+Shift+V', await isRegistered('Control+Shift+V'))
  check('__ytdcSetSettings / __ytdcBossKeyRecord 已挂上',
    (await app.evaluate(() => typeof globalThis.__ytdcSetSettings + typeof globalThis.__ytdcBossKeyRecord)) === 'functionfunction')

  // 1. 关闭、再打开
  let r = await setSettings({ bossKey: { enabled: false } })
  check('关闭：保存成功', r.ok && r.settings.bossKey.enabled === false, r)
  check('关闭：注销全局快捷键', !(await isRegistered('Control+Shift+V')))
  check('关闭：写入 config.json', saved()?.enabled === false, saved())
  r = await setSettings({ bossKey: { enabled: true } })
  check('打开：重新注册', r.ok && (await isRegistered('Control+Shift+V')), r)

  // 2. 改组合键：旧的注销、新的注册，保存规范写法
  r = await setSettings({ bossKey: { accelerator: 'alt+ctrl+k' } })
  check('改组合键：保存规范写法 Control+Alt+K', r.ok && r.settings.bossKey.accelerator === 'Control+Alt+K', r)
  check('改组合键：新的已注册、旧的已注销', (await isRegistered('Control+Alt+K')) && !(await isRegistered('Control+Shift+V')))

  // 3. 不能用的组合键：返回具体原因，注册不变
  for (const [acc, error] of [['Control+C', 'bossKeyErrorSystem'], ['Shift+K', 'bossKeyErrorModifier'], ['Control+Tab', 'bossKeyErrorApp']]) {
    r = await setSettings({ bossKey: { accelerator: acc } })
    check(`拒绝 ${acc}（${error}）`, !r.ok && r.error === error, r)
  }
  check('拒绝后原来的组合键仍然注册', await isRegistered('Control+Alt+K'))

  // 4. 被占用：同一进程先注册 Control+Alt+J，再设置成它会注册失败（macOS 上其它应用占用时 register 不会失败，
  //    只能这样模拟 Windows / Linux 的情况，boss-key 第 4 节）
  await app.evaluate(({ globalShortcut }) => globalShortcut.register('Control+Alt+J', () => {}))
  r = await setSettings({ bossKey: { accelerator: 'Control+Alt+J' } })
  check('被占用：返回 bossKeyTaken，不保存', !r.ok && r.error === 'bossKeyTaken' && saved()?.accelerator === 'Control+Alt+K', { r, saved: saved() })
  check('被占用：恢复原来的 Control+Alt+K', await isRegistered('Control+Alt+K'))
  await app.evaluate(({ globalShortcut }) => globalShortcut.unregister('Control+Alt+J'))

  // 5. 在设置 modal 里录制：push settings:open 打开"快捷键"分组
  await mainWin.evaluate((bw) => bw.webContents.send('settings:open', { tab: 'shortcuts' }))
  let opened = false
  for (let i = 0; i < 20 && !opened; i++) {
    await sleep(250)
    opened = (await ev(main, () => document.getElementById('ytdc-settings-host')?.style.display !== 'none')) === true
  }
  check('设置 modal 打开', opened)
  await sleep(800)
  await snap('boss-settings-idle')

  // 5.1 Esc 取消：录制期间注销，取消后恢复
  await record(true)
  await sleep(300)
  check('录制中：老板键暂时注销', !(await isRegistered('Control+Alt+K')))
  await snap('boss-settings-recording')
  await press('Escape')
  check('Esc 取消：恢复注册、设置不变', (await isRegistered('Control+Alt+K')) && saved()?.accelerator === 'Control+Alt+K')
  opened = (await ev(main, () => document.getElementById('ytdc-settings-host')?.style.display !== 'none')) === true
  check('Esc 取消：设置 modal 没有被一起关掉', opened)

  // 5.2 先按一个不能用的（⌘C / Ctrl+C），再按一个能用的
  await record(true)
  await sleep(300)
  await press('C', ['control'])
  await snap('boss-settings-rejected')
  check('不能用的组合键：继续录制、不保存', !(await isRegistered('Control+Alt+K')) && saved()?.accelerator === 'Control+Alt+K')
  await press('L', ['control', 'alt'])
  await sleep(800)
  check('录到 Control+Alt+L：保存并注册', saved()?.accelerator === 'Control+Alt+L' && (await isRegistered('Control+Alt+L')), saved())
  check('录到后旧的 Control+Alt+K 已注销', !(await isRegistered('Control+Alt+K')))
  await snap('boss-settings-saved')

  // 5.3 录制期间按客户端自己的快捷键（缩放）：被截获，不缩放
  const zoomBefore = await mainWin.evaluate((bw) => bw.webContents.getZoomFactor())
  await record(true)
  await sleep(300)
  await press('=', [process.platform === 'darwin' ? 'meta' : 'control'])
  const zoomAfter = await mainWin.evaluate((bw) => bw.webContents.getZoomFactor())
  check('录制中按缩放快捷键：不缩放', zoomBefore === zoomAfter, { zoomBefore, zoomAfter })
  await press('Escape')

  // 6. 自定义组合键能隐藏 / 显示（真实按键，仅 YTDC_BOSS_REAL_KEY=1，macOS）
  if (process.env.YTDC_BOSS_REAL_KEY === '1') {
    const { execFileSync } = await import('node:child_process')
    const keystroke = () => execFileSync('osascript', ['-e', 'tell application "System Events" to keystroke "l" using {control down, option down}'])
    keystroke()
    await sleep(1000)
    check('真实按键 ⌃⌥L：窗口隐藏', !(await mainWin.evaluate((bw) => bw.isVisible())))
    keystroke()
    await sleep(1200)
    check('真实按键 ⌃⌥L：窗口恢复', await mainWin.evaluate((bw) => bw.isVisible()))
  }

  // 7. 恢复默认
  r = await setSettings({ bossKey: { accelerator: 'Control+Shift+V' } })
  check('恢复默认 Control+Shift+V', r.ok && (await isRegistered('Control+Shift+V')) && !(await isRegistered('Control+Alt+L')), r)
}

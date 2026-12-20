// 小窗置顶与"小窗中点回到主页面"后主窗口尺寸的回归场景（docs/youtube-desktop.md 8.5、8.6、9.5、9.7 第 7 条）。
// 单窗口、多窗口各跑一次：S 进入小窗后窗口要真的置顶（BrowserWindow.isAlwaysOnTop() 在 Windows 上读的是
// WS_EX_TOPMOST）；单窗口小窗里按 A 回主页面，主窗口恢复进入小窗前的位置和尺寸、取消小窗自动加的置顶，
// 窗口状态记忆也不能被写成最小尺寸。最后验证固定按钮：点一下置顶，再点取消。
import fs from 'node:fs'
import path from 'node:path'

export async function run({ app, main, player, sleep, ev, check, opt, dataDir }) {
  const single = opt.mode === 'single'
  const mainWin = await app.browserWindow(main)
  const win = single ? mainWin : await app.browserWindow(player)
  const cls = () => ev(player, () => document.documentElement.className)
  const state = (w) =>
    w.evaluate((bw) => ({ bounds: bw.getBounds(), min: bw.getMinimumSize(), aot: bw.isAlwaysOnTop(), max: bw.isMaximized() }))
  const waitFor = async (fn, ms = 5000) => {
    const until = Date.now() + ms
    while (Date.now() < until) {
      if (await fn()) return true
      await sleep(100)
    }
    return false
  }

  const initial = await state(win)
  check('初始：没有置顶', initial.aot === false, initial)

  // S 进入小窗：窗口置顶，限制在视频比例的最小尺寸
  await player.keyboard.press('s')
  const inMini = await waitFor(async () => String(await cls()).includes('ytdc-mini'), 4000)
  await sleep(1000)
  check('S 进入小窗', inMini === true, await cls())
  const mini = await state(win)
  check('小窗：isAlwaysOnTop', mini.aot === true, mini)
  check('小窗：最小尺寸 288×162', JSON.stringify(mini.min) === JSON.stringify([288, 162]), mini.min)

  await player.keyboard.press('a')
  await sleep(1500)
  if (single) {
    check('单窗口：小窗里回主页面后播放页变成悬浮窗', String(await cls()).includes('ytdc-float'), await cls())
    const after = await state(win)
    check(
      '单窗口：主窗口恢复进入小窗前的位置和尺寸',
      JSON.stringify(after.bounds) === JSON.stringify(initial.bounds),
      { before: initial.bounds, after: after.bounds },
    )
    check('单窗口：退出小窗后取消自动加的置顶', after.aot === false, after)
    await sleep(2000)
    const later = await state(win)
    check(
      '单窗口：2s 后主窗口尺寸仍然正常（重绘兜底不再写回小窗尺寸）',
      JSON.stringify(later.bounds) === JSON.stringify(initial.bounds),
      { before: initial.bounds, later: later.bounds },
    )
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8')).windowState.main
      check(
        '单窗口：窗口状态记忆的正常尺寸没有被写成最小尺寸',
        saved.width === initial.bounds.width && saved.height === initial.bounds.height,
        saved,
      )
    } catch (e) {
      check('单窗口：读取窗口状态记忆', false, String(e))
    }

    // 悬浮窗"恢复"铺满，点 header 的固定按钮：主窗口置顶，再点取消
    await player.evaluate(() => document.querySelectorAll('#ytdc-mini-bar .ytdc-mb-float-only')[0]?.click())
    const restored = await waitFor(async () => !String(await cls()).includes('ytdc-float'), 4000)
    check('单窗口：悬浮窗恢复铺满', restored === true, await cls())
    await player.evaluate(() => document.querySelector('.ytdc-ph-pin')?.click())
    const pinned = await waitFor(async () => (await state(win)).aot === true, 2000)
    check('单窗口：点固定后主窗口置顶', pinned === true, await state(win))
    await player.evaluate(() => document.querySelector('.ytdc-ph-pin')?.click())
    const unpinned = await waitFor(async () => (await state(win)).aot === false, 2000)
    check('单窗口：再点取消固定', unpinned === true, await state(win))

    // 普通铺满播放页按 A 回主页面（不经过小窗）：主窗口尺寸不变，重绘兜底的 1px 还原照常工作
    await player.keyboard.press('a')
    const floated = await waitFor(async () => String(await cls()).includes('ytdc-float'), 4000)
    await sleep(1000)
    const homeAgain = await state(win)
    check(
      '单窗口：铺满播放页回主页面仍是悬浮窗、主窗口尺寸不变',
      floated === true && JSON.stringify(homeAgain.bounds) === JSON.stringify(initial.bounds),
      { cls: await cls(), before: initial.bounds, after: homeAgain.bounds },
    )
  } else {
    const after = await state(win)
    const mainState = await state(mainWin)
    check('多窗口：小窗还在、继续置顶', after.aot === true, after)
    check('多窗口：主窗口被提到前面且没有被置顶', mainState.aot === false, mainState)
    check('多窗口：播放窗口保持小窗状态', String(await cls()).includes('ytdc-mini'), await cls())
  }
}

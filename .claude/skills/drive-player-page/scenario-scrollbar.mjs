// 主界面 / 播放页页面滚动条下移到 header 以下（specs/scrollbar-below-header.md 6.2）：
// 在 Windows UI 预览下确认两条页面滚动条都是经典滚动条，截图留给 check-scrollbar-pixels.py 量 thumb 上沿。
import path from 'node:path'

/** 页面滚动条的几何：clientWidth 比 innerWidth 少一条 16px 滚动条；header 高度固定 */
const measure = (page, headerSelector) =>
  page.evaluate((sel) => {
    const de = document.documentElement
    const header = document.querySelector(sel)
    const r = header?.getBoundingClientRect()
    return {
      cls: de.className,
      innerWidth,
      innerHeight,
      clientWidth: de.clientWidth,
      scrollbarWidth: innerWidth - de.clientWidth,
      scrollHeight: de.scrollHeight,
      scrollable: de.scrollHeight > innerHeight,
      headerHeight: r?.height ?? null,
    }
  }, headerSelector)

export async function run({ main, player, sleep, ev, check, opt, dataDir }) {
  const mainWin = await ev(main, () => document.documentElement.classList.contains('ytdc-win'))
  if (mainWin !== true) {
    console.log('SKIP 滚动条验证需要经典滚动条：用 YTDC_UI_PLATFORM=win32 运行（macOS 默认覆盖式滚动条不在方案范围）')
    return
  }
  const shotDir = opt.shots
  const save = async (page, name) => {
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `${name}.png`) })
  }
  const near = (a, b) => Math.abs(a - b) <= 1

  // 1. 主界面：打开搜索结果页（未登录也有内容），确认页面实际可滚动
  let m = await measure(main, 'ytd-masthead')
  check('主界面是 ytdc-win', String(m.cls).includes('ytdc-win'), m.cls)
  check('主界面 header 64px', near(m.headerHeight, 64), m.headerHeight)
  await main.evaluate(() => { location.href = 'https://www.youtube.com/results?search_query=music' }).catch(() => {})
  await sleep(6000)
  m = await measure(main, 'ytd-masthead')
  check('主界面滚动条为 16px 经典滚动条', m.scrollbarWidth === 16, m.scrollbarWidth)
  check('主界面可以滚动', m.scrollable, { scrollHeight: m.scrollHeight, viewport: m.innerHeight })
  await save(main, 'main-top')
  await ev(main, () => window.scrollTo(0, 500))
  await sleep(700)
  await save(main, 'main-scroll')
  await ev(main, () => window.scrollTo(0, 0))
  await sleep(300)

  // 2. 播放页：48px header，页面滚动条同样 16px
  let p = await measure(player, '#ytdc-player-header')
  check('播放页是 ytdc-win', String(p.cls).includes('ytdc-win'), p.cls)
  check('播放页 header 48px', near(p.headerHeight, 48), p.headerHeight)
  check('播放页滚动条为 16px 经典滚动条', p.scrollbarWidth === 16, p.scrollbarWidth)
  check('播放页可以滚动', p.scrollable, { scrollHeight: p.scrollHeight, viewport: p.innerHeight })
  await save(player, 'player-top')
  await ev(player, () => window.scrollTo(0, 500))
  await sleep(700)
  await save(player, 'player-scroll')
  await ev(player, () => window.scrollTo(0, 0))
  await sleep(300)

  // 3. 剧场模式：header 仍是 48px，滚动条轨道不应该被容器高度变化影响
  await player.keyboard.press('x')
  await sleep(1500)
  p = await measure(player, '#ytdc-player-header')
  const theater = await ev(player, () => !!document.querySelector('ytd-watch-flexy[theater]'))
  check('X 进入剧场模式', theater === true, theater)
  check('剧场模式 header 仍为 48px', near(p.headerHeight, 48), p.headerHeight)
  await save(player, 'player-theater')
  await player.keyboard.press('x')
  await sleep(1200)

  // 4. 全屏：header 隐藏，页面滚动条不占宽度；退出后恢复
  const full = () =>
    player.evaluate(() => ({
      full: !!document.fullscreenElement,
      cls: document.documentElement.className,
      innerWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
  await player.keyboard.press('f')
  await sleep(1500)
  let f = await full()
  check('全屏时不显示页面滚动条', f.full && f.clientWidth === f.innerWidth, f)
  await save(player, 'player-fullscreen')
  await ev(player, () => document.exitFullscreen()).catch(() => {})
  await sleep(1200)
  f = await full()
  check('退出全屏后滚动条恢复 16px', !f.full && f.clientWidth === f.innerWidth - 16, f)

  // 5. 小窗：页面 overflow hidden，不显示滚动条；Esc 退出后恢复
  await player.keyboard.press('s')
  await sleep(1500)
  const mini = await ev(player, () => ({
    mini: document.documentElement.classList.contains('ytdc-mini'),
    innerWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  check('小窗时不显示页面滚动条', mini.mini && mini.clientWidth === mini.innerWidth, mini)
  await save(player, 'player-mini')
  await player.keyboard.press('Escape')
  await sleep(1200)
  p = await measure(player, '#ytdc-player-header')
  check('退出小窗后滚动条恢复 16px', p.scrollbarWidth === 16, p.scrollbarWidth)

  if (opt.zoom && Number(opt.zoom) !== 100) {
    console.log(`像素截图在 --zoom ${opt.zoom} 下会按缩放后的视口重新采样，--scale 不是固定的 2；先看上面的几何检查`)
  } else {
    console.log('像素核对（截图缩放 2x 时）：主界面 thumb 可见上沿应为 68px，播放页为 52px')
    console.log(`  python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py ${path.join(shotDir ?? '<shots>', 'main-top.png')} --scale 2 --expect-top 68`)
    console.log(`  python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py ${path.join(shotDir ?? '<shots>', 'player-top.png')} --scale 2 --expect-top 52`)
  }
  console.log(`数据目录：${dataDir}`)
}

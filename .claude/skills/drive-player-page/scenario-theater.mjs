// 剧场模式和右下角小播放器的验证场景（specs/2026-12-14-theater-mode.md 第 7 节）：
// 默认模式的右下角小播放器、剧场模式铺满、X 键、剧场模式的右下角小播放器、与小窗的切换。
// page.evaluate 跑在页面主世界，能读 DOM 和计算样式，读不到 preload 里的变量
// 客户端 header 高 48px；默认页面从 63px 开始（header 48 + 15px 边距，与 player.css 一致）。
// 剧场模式不留边距：剧场容器仍从 48px 开始，高度为窗口减 48px。
// 右下角小播放器的显示阈值和尺寸公式仍按可见区上沿 48px 算：它是固定浮层，不占页面内容的上边距。
const HEADER = 48
const PAGE_TOP = 63
export async function run({ player, sleep, ev, check, shot, setSize }) {
  const theater = () => ev(player, () => !!document.querySelector('ytd-watch-flexy')?.hasAttribute('theater'))
  const m = () =>
    ev(player, () => {
      const r = (s) => {
        const e = document.querySelector(s)
        if (!e) return null
        const b = e.getBoundingClientRect()
        return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) }
      }
      const mp = r('#movie_player')
      const hit = mp ? document.elementFromPoint(mp.x + mp.w / 2, mp.y + mp.h / 2) : null
      const top = document.querySelector('.ytdc-fixed-to-top')
      return {
        vw: innerWidth,
        cw: document.documentElement.clientWidth,
        vh: innerHeight,
        scrollY: Math.round(scrollY),
        corner: document.documentElement.classList.contains('ytdc-corner'),
        box: r('ytd-watch-flexy #full-bleed-container'),
        slot: r('ytd-watch-flexy #player-container'),
        mp,
        video: r('#movie_player video'),
        bar: r('#movie_player .ytp-chrome-bottom'),
        meta: r('ytd-watch-metadata'),
        toTop: top && !top.hidden ? r('.ytdc-fixed-to-top') : null,
        hitPlayer: !!hit?.closest('#movie_player'),
        hitHeader: !!document.elementFromPoint(innerWidth / 2, 10)?.closest('#ytdc-player-header'),
      }
    })
  const pressX = async () => {
    await player.keyboard.press('x')
    await sleep(1500)
  }
  const near = (a, b, d = 2) => Math.abs(a - b) <= d
  // 右下角小播放器的规则：播放器的占位容器整块滚到 header 下面时显示，否则不显示
  const ruleOk = (s) => s.corner === (s.slot.h > 0 && s.slot.b <= HEADER)
  const cornerAt = (s) => {
    const w = Math.min(400, s.vw * 0.4, ((s.vh - HEADER - 84 - 24) * 16) / 9)
    return s.mp && near(s.mp.r, s.cw - 24) && near(s.mp.b, s.vh - 84) && near(s.mp.w, w) && near(s.mp.h, (w * 9) / 16)
  }

  // 0. 默认模式：播放器滚出可视区后显示右下角小播放器
  if (await theater()) await pressX()
  let s = await m()
  check('默认模式：播放器在页面顶部正常显示', !s.corner && s.mp.y >= PAGE_TOP && s.mp.w < s.vw, s.mp)
  await ev(player, (y) => window.scrollTo(0, y), s.slot.b - HEADER - 30)
  await sleep(800)
  s = await m()
  check('默认模式：播放器还露出一部分时不显示右下角播放器', !s.corner && ruleOk(s), { scrollY: s.scrollY, slot: s.slot })
  await ev(player, (y) => window.scrollTo(0, y), s.scrollY + 31)
  await sleep(1500)
  s = await m()
  check('默认模式：播放器整块滚出后显示右下角播放器', s.corner && cornerAt(s), { scrollY: s.scrollY, mp: s.mp })
  check('默认模式：小播放器在页面内容上层（可点击）', s.hitPlayer)
  check('默认模式：回到顶部按钮可见且不被遮挡', s.toTop && s.toTop.y >= s.mp.b, { toTop: s.toTop, mpBottom: s.mp?.b })
  check('默认模式：占位容器保持原尺寸（不塌陷）', s.slot.h > 300, s.slot)
  await shot('0-default-corner')
  await ev(player, () => window.scrollTo(0, 0))
  await sleep(1500)
  s = await m()
  check('默认模式：回到顶部恢复原位', !s.corner && s.mp.y >= PAGE_TOP && s.video.w > 400, s.mp)

  // 1. X 进入剧场模式，播放器铺满 header 以下
  check('初始为默认模式', !(await theater()))
  await pressX()
  check('X 进入剧场模式', await theater())
  s = await m()
  check('剧场容器从 header 下沿开始、高度为窗口减 48px（不留边距）', s.box && s.box.y === HEADER && near(s.box.h, s.vh - HEADER), s.box)
  check('播放器和容器同尺寸', s.mp && near(s.mp.w, s.box.w) && near(s.mp.h, s.box.h), s.mp)
  check('标题在第一屏之外', s.meta && s.meta.y >= s.vh, s.meta)
  await shot('1-theater')

  // 2. X 再按一次退出，再按进入
  await pressX()
  check('X 退出剧场模式', !(await theater()))
  await pressX()
  check('X 再次进入剧场模式', await theater())

  // 3. 没滚过一屏：不显示小播放器
  s = await m()
  await ev(player, (y) => window.scrollTo(0, y), s.vh - HEADER - 60)
  await sleep(800)
  s = await m()
  check('滚动不到一屏时不显示右下角播放器', !s.corner && s.mp.y < HEADER, { scrollY: s.scrollY, mp: s.mp })

  // 4. 滚过一屏：右下角小播放器
  await ev(player, (y) => window.scrollTo(0, y), s.vh)
  await sleep(1500)
  s = await m()
  const w = Math.min(400, s.vw * 0.4, ((s.vh - HEADER - 84 - 24) * 16) / 9)
  check('滚过一屏后显示右下角播放器', s.corner && ruleOk(s), { scrollY: s.scrollY })
  check('位置：右 24px、下 84px', s.mp && near(s.mp.r, s.cw - 24) && near(s.mp.b, s.vh - 84), s.mp)
  check('尺寸：宽 min(400, 40vw)，16:9', s.mp && near(s.mp.w, w) && near(s.mp.h, (w * 9) / 16), { mp: s.mp, expectW: Math.round(w) })
  check('画面和控制栏按小尺寸重排', s.video && s.video.w <= s.mp.w + 1 && s.bar && s.bar.w < s.mp.w, { video: s.video, bar: s.bar })
  check('小播放器在页面内容上层（可点击）', s.hitPlayer)
  check('回到顶部按钮可见且不被遮挡', s.toTop && s.toTop.y >= s.mp.b, { toTop: s.toTop, mpBottom: s.mp?.b })
  check('header 仍在最上层', s.hitHeader)
  await shot('2-corner')

  // 5. 深滚动（评论、推荐列表继续加载）后位置不变
  await ev(player, () => window.scrollTo(0, 3000))
  await sleep(2500)
  s = await m()
  check('深滚动后仍在右下角', s.corner && near(s.mp.r, s.cw - 24) && near(s.mp.b, s.vh - 84) && s.hitPlayer, s.mp)

  // 6. YouTube 的弹出层要盖在小播放器上
  const z = await ev(player, () => {
    const btn = document.querySelector('#secondary yt-lockup-view-model button[aria-label], #secondary ytd-menu-renderer yt-icon-button button, #secondary ytd-menu-renderer button')
    if (!btn) return { opened: false }
    btn.scrollIntoView({ block: 'center' })
    btn.click()
    return { opened: true }
  })
  await sleep(1200)
  const pop = await ev(player, () => {
    const d = [...document.querySelectorAll('tp-yt-iron-dropdown, ytd-popup-container > *, yt-sheet-view-model, tp-yt-paper-dialog')].find((e) => e.getBoundingClientRect().height > 0)
    if (!d) return null
    let z = 'auto'
    for (let e = d; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.zIndex !== 'auto' && cs.position !== 'static') z = cs.zIndex
    }
    return { tag: d.tagName.toLowerCase(), z: Number(z) }
  })
  if (z.opened && pop) check('YouTube 菜单的 z-index 高于小播放器容器（2100）', pop.z > 2100, pop)
  else console.log('SKIP 没找到可打开的菜单，弹出层层级未测', z, pop)
  // 关菜单不能按 Esc：2026-12 起 YouTube 的 Esc 会同时退出剧场模式。点页面左边空白处关闭
  await player.mouse.click(4, 400)
  await sleep(800)
  check('（前置）关闭菜单后仍在剧场模式', await theater())

  // 7. 回到顶部：恢复铺满
  await ev(player, () => window.scrollTo(0, 0))
  await sleep(1500)
  s = await m()
  check('回到顶部后恢复铺满', !s.corner && s.mp && s.mp.y === HEADER && near(s.mp.h, s.vh - HEADER), s.mp)
  check('恢复后画面重新铺满', s.video && s.video.w > 400, s.video)

  // 8. 小播放器状态下按 T 退出剧场：切到默认模式后按默认模式的位置重新判断
  await ev(player, (y) => window.scrollTo(0, y), s.vh + 100)
  await sleep(1200)
  check('（前置）右下角播放器已显示', (await m()).corner)
  await player.keyboard.press('t')
  await sleep(1500)
  s = await m()
  check('按 T 退出剧场后按默认模式重新判断', !(await theater()) && ruleOk(s) && (!s.corner || cornerAt(s)), { scrollY: s.scrollY, corner: s.corner, slot: s.slot, mp: s.mp })
  await ev(player, () => window.scrollTo(0, 0))
  await sleep(800)
  await pressX()

  // 9. 小播放器状态下进入客户端小窗（S）再退出（Esc）
  s = await m()
  await ev(player, (y) => window.scrollTo(0, y), s.vh + 100)
  await sleep(1200)
  check('（前置）右下角播放器已显示', (await m()).corner)
  // 窗口缩放动画期间页面要先切到小窗布局（隐藏 header）再缩放，按帧采样 header 有没有在小窗里露出过、
  // 视频有没有在窗口比例和视频比例不一致时露出顶部空白（ytdc-cover 只在 shrinking 期间铺满）
  await ev(player, () => {
    window.__miniFlash = []
    const t0 = performance.now()
    let last = ''
    const tick = () => {
      const root = document.documentElement
      const h = document.getElementById('ytdc-player-header')
      const header = !!h && getComputedStyle(h).display !== 'none' && h.getBoundingClientRect().height > 0
      const mini = root.classList.contains('ytdc-mini')
      const v = document.querySelector('#movie_player video')?.getBoundingClientRect()
      const gap = !!v && (v.top > 0 || v.height < innerHeight - 1)
      const key = `${mini}|${header}|${gap}`
      if (key !== last) {
        window.__miniFlash.push({ t: Math.round(performance.now() - t0), mini, header, gap })
        last = key
      }
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await player.keyboard.press('s')
  await sleep(2500)
  s = await m()
  const flash = await ev(player, () => window.__miniFlash.filter((f) => f.mini && f.header))
  check('进入小窗过程中 header 没有在小窗里露出', Array.isArray(flash) && flash.length === 0, flash)
  const gaps = await ev(player, () => window.__miniFlash.filter((f) => f.mini && f.gap))
  check('进入小窗过程中视频始终铺满，没有露出顶部空白', Array.isArray(gaps) && gaps.length === 0, gaps)
  const fill = await ev(player, () => !!document.querySelector('#movie_player.ytdc-fill-player') && !document.querySelector('.ytdc-corner-player'))
  check('进入小窗：撤掉右下角样式，由小窗铺满接管', fill && !s.corner && s.mp.x === 0 && s.mp.y === 0 && near(s.mp.w, s.vw), s.mp)
  await shot('3-mini')
  // 退出小窗：先隐藏页面内容再恢复窗口，页面切回正常布局并渲染完成后才显示。按帧采样确认
  // 经过隐藏阶段，且隐藏覆盖了“窗口已恢复、页面还在小窗布局”的切换
  await ev(player, () => {
    window.__miniExitFrames = []
    const t0 = performance.now()
    let last = ''
    const tick = () => {
      const root = document.documentElement
      const mini = root.classList.contains('ytdc-mini')
      const exiting = root.classList.contains('ytdc-mini-exiting')
      const opacity = getComputedStyle(document.body).opacity
      const key = `${mini}|${exiting}|${opacity}|${innerWidth}`
      if (key !== last) {
        window.__miniExitFrames.push({ w: innerWidth, mini, exiting, opacity })
        last = key
      }
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await player.keyboard.press('Escape')
  await sleep(2500)
  s = await m()
  const exitFrames = await ev(player, () => window.__miniExitFrames)
  const hiddenExit = Array.isArray(exitFrames) ? exitFrames.filter((f) => f.exiting) : []
  check(
    '退出小窗：隐藏覆盖窗口和页面布局的切换',
    hiddenExit.length > 0 && hiddenExit.some((f) => f.w > 600 && !f.mini) && hiddenExit.every((f) => f.opacity === '0'),
    hiddenExit.slice(0, 5),
  )
  const exitEnd = await ev(player, () => ({
    exiting: document.documentElement.classList.contains('ytdc-mini-exiting'),
    opacity: getComputedStyle(document.body).opacity,
  }))
  check('退出小窗后隐藏类已移除、页面可见', exitEnd && !exitEnd.exiting && exitEnd.opacity === '1', exitEnd)
  check('退出小窗后布局正常（小窗会把页面滚回顶部）', !s.corner && s.mp.y === HEADER && near(s.mp.h, s.vh - HEADER), { scrollY: s.scrollY, mp: s.mp })

  // 10. 窄窗口：宽度按 40vw 收窄。单窗口模式主窗口最小 1000×640，多窗口模式播放窗口最小 640×400，
  // 实际视口以测量为准
  await setSize(700, 520)
  await ev(player, () => window.scrollTo(0, 0))
  await sleep(800)
  s = await m()
  await ev(player, (y) => window.scrollTo(0, y), s.vh + 100)
  await sleep(1500)
  s = await m()
  const w2 = Math.min(400, s.vw * 0.4, ((s.vh - HEADER - 84 - 24) * 16) / 9)
  check('窄窗口：右下角播放器按比例收窄', s.corner && near(s.mp.w, w2) && near(s.mp.r, s.cw - 24), { vw: s.vw, vh: s.vh, mp: s.mp, expectW: Math.round(w2) })
  check('窄窗口：剧场容器仍为窗口减 48px', near(s.box.h, s.vh - HEADER), s.box)
  await shot('4-narrow-corner')

  // 11. 播放页内点推荐视频：页面回到顶部，小播放器撤掉
  const href = await ev(player, () => {
    const a = document.querySelector('#secondary a[href^="/watch"]')
    if (!a) return null
    a.click()
    return a.getAttribute('href')
  })
  if (href) {
    await sleep(4000)
    s = await m()
    check('页内切换视频后回到铺满', !s.corner && s.mp.y === HEADER && (await theater()), { href, scrollY: s.scrollY, mp: s.mp })
  } else console.log('SKIP 推荐列表里没有视频链接')
}

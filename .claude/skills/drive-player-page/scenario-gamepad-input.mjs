// 手柄方案的输入机制实测（specs/2026-12-17-gamepad.md 3.1）：不需要真实手柄。
// 检查 Gamepad API 在 youtube.com 上可用；页面内合成事件不产生用户激活、requestFullscreen 被拒；
// 主进程 sendInputEvent 的按键 / 点击产生用户激活，k、j、l、←→、↑↓、mouseWheel 在播放页上的效果；首页卡片结构。
// 用户激活只能用主进程的 executeJavaScript（userGesture 默认 false）测：Playwright 的 page.evaluate 带用户手势，
// 调用一次就会让页面获得临时激活
export async function run({ app, main, player, sleep, ev, check }) {
  const onWatch = (fn, arg) =>
    app.evaluate(async ({ webContents }, a) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/watch'))
      if (!wc) return { error: 'no player webContents' }
      // eslint-disable-next-line no-new-func
      return new Function('wc', 'arg', `return (${a.fn})(wc, arg)`)(wc, a.arg)
    }, { fn: fn.toString(), arg })

  // 1. 用户激活：启动脚本里的 page.evaluate 给过激活，先等它过期（临时激活约 5s）
  const ua = await onWatch(async (wc) => {
    const q = () => wc.executeJavaScript('navigator.userActivation.isActive')
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    await wait(6500)
    const out = { expired: await q() }
    await wc.executeJavaScript(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', keyCode: 81, bubbles: true, cancelable: true, composed: true })); 1`)
    out.synthKey = await q()
    await wc.executeJavaScript(`document.querySelector('ytd-watch-metadata h1')?.click(); 1`)
    out.elementClick = await q()
    out.fullscreen = await wc.executeJavaScript(`document.documentElement.requestFullscreen().then(() => document.exitFullscreen().then(() => 'entered'), (e) => 'rejected: ' + e.name)`)
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'q' })
    wc.sendInputEvent({ type: 'char', keyCode: 'q' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'q' })
    await wait(150)
    out.sendKey = await q()
    await wait(6500)
    const r = await wc.executeJavaScript(`(() => { const r = document.querySelector('ytd-watch-metadata h1').getBoundingClientRect(); return { x: Math.round(r.x + 5), y: Math.round(r.y + r.height / 2) } })()`)
    wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    await wait(150)
    out.sendClick = await q()
    return out
  })
  check('临时激活已过期', ua.expired === false, ua)
  check('页面内派发 keydown 不产生激活', ua.synthKey === false)
  check('element.click() 不产生激活', ua.elementClick === false)
  check('没有激活时 requestFullscreen 被拒', String(ua.fullscreen).startsWith('rejected'), ua.fullscreen)
  check('sendInputEvent 按键产生激活', ua.sendKey === true)
  check('sendInputEvent 点击产生激活', ua.sendClick === true)

  // 2. Gamepad API（主世界和隔离世界是同一个 navigator 实现）
  const gp = async (page) => ev(page, () => {
    try {
      const g = navigator.getGamepads()
      return { ok: true, len: g.length, secure: isSecureContext, policy: document.featurePolicy?.allowsFeature?.('gamepad') }
    } catch (e) {
      return { ok: false, err: String(e) }
    }
  })
  const gm = await gp(main)
  check('主页面 getGamepads 可用', gm.ok && gm.policy === true, gm)
  const gpp = await gp(player)
  check('播放页 getGamepads 可用', gpp.ok && gpp.policy === true, gpp)

  // 3. sendInputEvent 按键、点击、滚轮在播放页上的效果（坐标是 CSS 像素 × 缩放）
  const send = (events) => onWatch((wc, list) => {
    const z = wc.getZoomFactor()
    for (const e of list) {
      const x = { ...e }
      if (typeof x.x === 'number') {
        x.x = Math.round(x.x * z)
        x.y = Math.round(x.y * z)
      }
      wc.sendInputEvent(x)
    }
    return z
  }, events)
  const key = (k, modifiers) => [
    { type: 'keyDown', keyCode: k, modifiers },
    ...(k.length === 1 ? [{ type: 'char', keyCode: k, modifiers }] : []),
    { type: 'keyUp', keyCode: k, modifiers },
  ]
  const vs = () => ev(player, () => {
    const v = document.querySelector('#movie_player video')
    const p = document.querySelector('#movie_player')
    return { t: v ? v.currentTime : NaN, paused: v?.paused, vol: p?.getVolume?.(), scrollY: Math.round(scrollY) }
  })
  const step = async (events, ms = 800) => {
    const b = await vs()
    await send(events)
    await sleep(ms)
    return { b, a: await vs() }
  }

  let r = await step(key('k'))
  check('sendInputEvent k 切换暂停', r.a.paused !== r.b.paused, { before: r.b.paused, after: r.a.paused })
  if (r.a.paused) await step(key('k'))

  await ev(player, () => {
    document.activeElement?.blur?.()
    window.scrollTo(0, 0)
  })
  await sleep(300)
  r = await step(key('Right'))
  check('焦点在 body：→ 快进约 5 秒', r.a.t - r.b.t > 4, { from: r.b.t, to: r.a.t })
  r = await step(key('Left'))
  check('焦点在 body：← 快退约 5 秒', r.b.t - r.a.t > 3, { from: r.b.t, to: r.a.t })
  r = await step(key('l'))
  check('l 快进约 10 秒', r.a.t - r.b.t > 9, { from: r.b.t, to: r.a.t })
  r = await step(key('j'))
  check('j 快退约 10 秒', r.b.t - r.a.t > 8, { from: r.b.t, to: r.a.t })
  r = await step(key('Down'))
  check('焦点在 body：↓ 滚动页面，不调音量', r.a.scrollY > r.b.scrollY && r.a.vol === r.b.vol, { scroll: [r.b.scrollY, r.a.scrollY], vol: [r.b.vol, r.a.vol] })
  await step(key('Up'))

  await ev(player, () => document.querySelector('#movie_player')?.focus({ preventScroll: true }))
  await sleep(200)
  r = await step(key('Down'))
  check('焦点在 #movie_player：↓ 音量减小', r.a.vol < r.b.vol, { vol: [r.b.vol, r.a.vol] })
  await step(key('Up'))

  const btn = await ev(player, () => {
    const b = document.querySelector('#movie_player .ytp-play-button')?.getBoundingClientRect()
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null
  })
  if (btn) {
    const click = [
      { type: 'mouseMove', x: btn.x, y: btn.y },
      { type: 'mouseDown', x: btn.x, y: btn.y, button: 'left', clickCount: 1 },
      { type: 'mouseUp', x: btn.x, y: btn.y, button: 'left', clickCount: 1 },
    ]
    r = await step(click)
    check('sendInputEvent 点击播放按钮切换暂停', r.a.paused !== r.b.paused, { before: r.b.paused, after: r.a.paused })
    if (r.a.paused) await step(click)
  } else check('找到播放按钮', false)

  await ev(player, () => window.scrollTo(0, 0))
  await sleep(300)
  const vp = await ev(player, () => ({ w: innerWidth, h: innerHeight }))
  // 先 mouseMove 到滚轮位置：紧接在点击播放按钮之后直接发 mouseWheel，有一次没有滚动
  const wx = vp.w - 200
  const wy = vp.h - 100
  r = await step([{ type: 'mouseMove', x: wx, y: wy }, { type: 'mouseWheel', x: wx, y: wy, deltaX: 0, deltaY: -300, canScroll: true }], 1500)
  check('mouseWheel deltaY 为负时向下滚', r.a.scrollY > 0, { scrollY: r.a.scrollY })

  // 4. 首页卡片结构（gamepad 8.2 的选择器依据）：主页面重新打开首页
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://www.youtube.com/') && !w.getURL().includes('/watch'))
    wc?.loadURL('https://www.youtube.com/')
  })
  for (let i = 0; i < 40; i++) {
    await sleep(500)
    if ((await ev(main, () => document.querySelectorAll('ytd-rich-item-renderer').length)) > 4) break
  }
  await sleep(2000)
  const home = await ev(main, () => {
    const d = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.getAttribute('role') ? `[role=${e.getAttribute('role')}]` : '') + (e.hasAttribute('tabindex') ? `[tabindex=${e.getAttribute('tabindex')}]` : '')
    const card = document.querySelector('ytd-rich-item-renderer:has(yt-lockup-view-model)')
    const sel = 'a[href], button, select, textarea, input:not([type="hidden"]), [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"], [role="tab"], [role="option"], [role="menuitem"]'
    const all = [...document.querySelectorAll(sel)]
    const inView = all.filter((e) => {
      const r = e.getBoundingClientRect()
      return r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    })
    const onTop = inView.filter((e) => {
      const r = e.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return hit && (hit === e || e.contains(hit) || hit.contains(e))
    })
    return {
      richItems: document.querySelectorAll('ytd-rich-item-renderer').length,
      lockups: document.querySelectorAll('ytd-rich-item-renderer yt-lockup-view-model').length,
      shorts: document.querySelectorAll('ytm-shorts-lockup-view-model, ytd-reel-item-renderer').length,
      cardClickables: card ? [...card.querySelectorAll(sel)].map(d) : [],
      candidates: { all: all.length, inView: inView.length, onTop: onTop.length },
    }
  })
  check('首页有视频卡片', home.lockups > 0, home)
}

// 手柄操作（specs/2026-12-17-gamepad.md 16.2）：用假手柄驱动真实应用，不需要真实手柄。
// 未打包时主进程挂了 __ytdcGamepad（假手柄状态，发给全部页面）、__ytdcGamepadFocus（把某个页面所在的窗口当作前台窗口，
// YTDC_INACTIVE 的窗口不抢前台，没有窗口有焦点）、__ytdcGamepadResponder（当前响应页面）。
// 从按键状态机往后的路径（映射、焦点、gamepad:input、sendInputEvent）都和真实手柄一样。
// 既能接 run.mjs（真实 YouTube），也能接 gamepad-fixture.mjs（本地夹具页面，离线可跑）。
const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, menu: 9, up: 12, down: 13, left: 14, right: 15 }
const CARDS = 'ytd-page-manager ytd-rich-item-renderer'

export async function run(ctx) {
  const { app, main, sleep, ev, check, opt } = ctx
  const multi = opt.mode === 'multi'
  const pad = (down = [], axes = []) => {
    const buttons = Array(17).fill(0)
    for (const b of down) buttons[BTN[b]] = 1
    return app.evaluate((_e, s) => globalThis.__ytdcGamepad(s), { buttons, axes })
  }
  const press = async (b, hold = 60, after = 350) => {
    await pad([b])
    await sleep(hold)
    await pad()
    await sleep(after)
  }
  const focus = (role) => app.evaluate((_e, r) => globalThis.__ytdcGamepadFocus(r === 'real' ? undefined : r), role)
  const responder = () => app.evaluate(() => globalThis.__ytdcGamepadResponder())
  const setSettings = (patch) => app.evaluate((_e, p) => globalThis.__ytdcSetSettings(p), patch)
  const playerPage = () => app.windows().find((p) => p !== main && /\/(watch|shorts|live)/.test(p.url()))
  const shellPage = () => app.windows().find((p) => p.url().startsWith('file:') && p.url().includes('/browser.html'))
  const playerState = () =>
    app.evaluate(() => {
      const s = globalThis.__ytdcPlayers().state
      return { opened: s.opened, shown: s.shown, float: s.float, mini: s.mini }
    })
  /** 焦点框的位置，和 sel 匹配的元素里被它框住的那个（框紧贴目标外沿，比目标大一个边框宽度） */
  const ring = (page, sel) =>
    ev(
      page,
      (sel) => {
        const el = document.getElementById('ytdc-gamepad-ring')
        if (!el || !el.classList.contains('ytdc-on')) return { on: false }
        const r = el.getBoundingClientRect()
        const o = parseFloat(getComputedStyle(el).borderTopWidth) || 0
        const out = { on: true, x: Math.round(r.x + o), y: Math.round(r.y + o), w: Math.round(r.width - o * 2), h: Math.round(r.height - o * 2), index: -1 }
        if (sel) {
          const list = [...document.querySelectorAll(sel)]
          out.index = list.findIndex((e) => {
            const b = e.getBoundingClientRect()
            return Math.abs(b.x - out.x) <= 2 && Math.abs(b.y - out.y) <= 2 && Math.abs(b.width - out.w) <= 2 && Math.abs(b.height - out.h) <= 2
          })
        }
        return out
      },
      sel,
    )
  /** 焦点框中心命中的元素在不在 sel 里 */
  const ringHit = (page, sel) =>
    ev(
      page,
      (sel) => {
        const el = document.getElementById('ytdc-gamepad-ring')
        if (!el?.classList.contains('ytdc-on')) return { on: false }
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { on: true, inside: !!hit?.closest(sel), hit: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') : null }
      },
      sel,
    )
  const keyLog = (page) =>
    ev(page, () => {
      window.__gpKeys = []
      if (window.__gpKeyHook) return
      window.__gpKeyHook = true
      window.addEventListener('keydown', (e) => window.__gpKeys.push({ key: e.key, trusted: e.isTrusted, active: navigator.userActivation.isActive }), true)
    })
  const keys = (page) => ev(page, () => window.__gpKeys ?? [])
  const menuShown = (page) => ev(page, () => document.getElementById('ytdc-gamepad-menu-host')?.style.display === 'block')

  // ---- 1. 播放页（启动脚本已经打开了一个视频）----
  let player = ctx.player ?? playerPage()
  await focus(multi ? 'player' : 'main')
  await sleep(300)
  check('播放页铺满时由播放页响应', (await responder()) === 'player', await responder())
  await keyLog(player)
  await press('down')
  const pr = await ring(player, '#movie_player')
  check('播放页第一次按方向键：焦点框在播放器上', pr.on && pr.index === 0, pr)
  await press('x')
  let k = await keys(player)
  check('X 发出可信的 k，带用户激活', k.some((e) => e.key === 'k' && e.trusted && e.active), k)
  await keyLog(player)
  await press('lt')
  await press('rt')
  k = await keys(player)
  check('LT / RT 发出 j / l', k.some((e) => e.key === 'j') && k.some((e) => e.key === 'l'), k.map((e) => e.key))
  await keyLog(player)
  await pad(['rt'])
  await sleep(950)
  await pad()
  await sleep(200)
  k = await keys(player)
  const ls = k.filter((e) => e.key === 'l').length
  check('按住 RT 重复快进（400ms 后每 250ms 一次）', ls >= 3 && ls <= 4, ls)
  await keyLog(player)
  await press('lb')
  k = await keys(player)
  check('LB 发出 Shift+P', k.some((e) => e.key === 'P'), k.map((e) => e.key))

  // 手柄菜单：打开、B 关闭；再打开选"小窗播放"，小窗里 B 退出小窗
  await press('menu')
  check('菜单键打开手柄菜单', await menuShown(player))
  await press('b')
  check('B 关闭手柄菜单', !(await menuShown(player)))
  await press('menu')
  await press('down') // 回到主界面 → 小窗播放
  await press('a', 60, 1800)
  let ps = await playerState()
  check('手柄菜单里执行"小窗播放"', ps.mini, ps)
  await press('b', 60, 1800)
  ps = await playerState()
  check('小窗里 B 退出小窗', !ps.mini, ps)

  // ---- 2. 选择键切换页面，按住只切一次 ----
  await pad(['select'])
  await sleep(900)
  await pad()
  await sleep(1500)
  if (multi) await focus('main')
  await sleep(300)
  check('选择键切到主界面（按住只切一次）', (await responder()) === 'main', { responder: await responder(), state: await playerState() })
  if (!multi) check('单窗口：播放页缩成悬浮窗，主页面响应', (await playerState()).float)
  await press('select', 60, 1500)
  if (multi) await focus('player')
  await sleep(300)
  check('再按选择键回到播放页', (await responder()) === 'player', await responder())
  await press('b', 60, 1500)
  if (multi) await focus('main')
  await sleep(300)
  check('播放页 B 回到主界面', (await responder()) === 'main', { responder: await responder(), state: await playerState() })

  // ---- 3. 主界面网格 ----
  await ev(main, () => window.scrollTo(0, 0))
  await sleep(500)
  const cols = await ev(
    main,
    (sel) => {
      const list = [...document.querySelectorAll(sel)]
      const top = list[0]?.getBoundingClientRect().top
      return list.filter((e) => Math.abs(e.getBoundingClientRect().top - top) < 2).length
    },
    CARDS,
  )
  await press('down')
  let r0 = await ring(main, CARDS)
  check('主界面第一次按方向键：焦点框在第一张卡片上', r0.on && r0.index === 0, r0)
  await press('right')
  const r1 = await ring(main, CARDS)
  check('→ 到同一行的下一张', r1.index === 1, r1)
  await press('down', 60, 800)
  const r2 = await ring(main, CARDS)
  check('↓ 到正下方的卡片', r2.index === 1 + cols, { ...r2, cols })
  await press('up', 60, 800)
  await press('left')
  await press('left')
  const guide = await ringHit(main, 'tp-yt-app-drawer, ytd-mini-guide-renderer')
  check('第一列按 ← 进左侧菜单', guide.inside, guide)
  await press('right')
  r0 = await ring(main, CARDS)
  check('从左侧菜单 → 回到网格', r0.index >= 0, r0)

  // 键鼠共存：动鼠标后焦点框隐藏，再按方向键回到原目标
  const before = await ring(main, CARDS)
  await app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('https://www.youtube.com/') && !w.webContents.getURL().includes('/watch'))?.webContents
    wc?.sendInputEvent({ type: 'mouseMove', x: 50, y: 300 })
    wc?.sendInputEvent({ type: 'mouseMove', x: 120, y: 340 })
  })
  await sleep(300)
  check('动鼠标后焦点框隐藏', !(await ring(main)).on)
  await press('down')
  const back = await ring(main, CARDS)
  check('再按方向键回到原来的目标（不移动）', back.on && back.index === before.index, { before: before.index, after: back.index })

  // 卡片的"更多操作"菜单：X 打开，焦点只在菜单里，B 关闭后回到卡片
  await press('x', 60, 1000)
  const pop = await ringHit(main, 'ytd-popup-container, tp-yt-iron-dropdown')
  check('X 打开卡片菜单，焦点进菜单', pop.on && pop.inside, pop)
  await press('b', 60, 800)
  const afterPop = await ring(main, CARDS)
  const popupGone = await ev(main, () => ![...document.querySelectorAll('ytd-popup-container tp-yt-iron-dropdown')].some((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none'))
  check('B 关闭卡片菜单，焦点回到卡片', popupGone && afterPop.index === before.index, { popupGone, ...afterPop })

  // 设置 modal：方向键在里面移动，RB 换分组，B 关闭
  // 多窗口模式下 getAllWindows()[0] 不一定是主窗口，按主页面取窗口
  await (await app.browserWindow(main)).evaluate((bw) => bw.webContents.send('settings:open', { tab: 'shortcuts' }))
  await sleep(800)
  await press('down')
  const inModal = await ringHit(main, '#ytdc-settings-host')
  check('设置 modal 打开时焦点进 modal', inModal.on && inModal.inside, inModal)
  await press('rb')
  await press('b')
  check('B 关闭设置 modal', (await ev(main, () => document.getElementById('ytdc-settings-host')?.style.display)) === 'none')
  const backInGrid = await ring(main, CARDS)
  check('关闭设置后焦点回到卡片', backInGrid.index === before.index, backInGrid)

  // A 打开卡片：播放页打开这张卡片的视频
  const href = await ev(
    main,
    (sel) => {
      const ringEl = document.getElementById('ytdc-gamepad-ring')
      const r = ringEl.getBoundingClientRect()
      const o = parseFloat(getComputedStyle(ringEl).borderTopWidth) || 0
      const card = [...document.querySelectorAll(sel)].find((e) => Math.abs(e.getBoundingClientRect().y - r.y - o) <= 2 && Math.abs(e.getBoundingClientRect().x - r.x - o) <= 2)
      return card?.querySelector('a[href*="/watch"]')?.getAttribute('href') ?? ''
    },
    CARDS,
  )
  const vid = (href.match(/v=([\w-]{11})/) ?? [])[1]
  await press('a', 60, 3500)
  player = playerPage()
  ps = await playerState()
  check('A 打开卡片的视频', !!vid && !!player && player.url().includes(vid) && ps.opened, { vid, url: player?.url(), ps })

  // ---- 4. 由谁响应、设置 ----
  if (multi) await focus('player')
  await sleep(500)
  check('打开视频后由播放页响应', (await responder()) === 'player', await responder())
  await focus(null)
  await sleep(200)
  check('客户端不在前台时没有页面响应', (await responder()) === null)
  await focus(multi ? 'player' : 'main')
  await setSettings({ gamepad: { enabled: false } })
  await sleep(300)
  check('关闭手柄操作后没有页面响应', (await responder()) === null)
  await setSettings({ gamepad: { enabled: true, confirm: 'east' } })
  await sleep(300)
  player = playerPage()
  await keyLog(player)
  await press('down')
  await press('b') // east：右方键（1 号键）是确认，焦点在播放器上发 k
  k = await keys(player)
  check('确认键改成右方键后 1 号键确认', k.some((e) => e.key === 'k'), k.map((e) => e.key))
  await setSettings({ gamepad: { confirm: 'south' } })
  await sleep(300)

  // ---- 5. 内置浏览器：← / → 在 header 按钮之间移动，↓ 滚动网页，B 回到主界面 ----
  await app.evaluate((_e, u) => globalThis.__ytdcBrowsers().open(u, 'test'), opt.browserUrl ?? 'https://example.com/')
  await sleep(2500)
  if (multi) await focus('browser')
  await sleep(300)
  check('内置浏览器由壳页响应', (await responder()) === 'browser', await responder())
  const scrollY = () => app.evaluate(async () => (await globalThis.__ytdcBrowsers().contents()?.executeJavaScript('Math.round(scrollY)')) ?? -1)
  const sy0 = await scrollY()
  await press('down', 60, 700)
  const sy1 = await scrollY()
  const scrollable = await app.evaluate(async () => globalThis.__ytdcBrowsers().contents()?.executeJavaScript('document.documentElement.scrollHeight > innerHeight + 200'))
  if (scrollable) check('↓ 滚动网页', sy1 > sy0, { sy0, sy1 })
  else console.log('SKIP ↓ 滚动网页（页面不够长）')
  const shell = shellPage()
  await press('right')
  check('← / → 在 header 按钮之间移动', !!shell && (await ring(shell)).on)
  await press('b', 60, 1500)
  const open = await app.evaluate(() => globalThis.__ytdcBrowsers().isOpen())
  // 单窗口：browser:go-main 关闭浏览器页；多窗口：只把主窗口提到前面，浏览器窗口保留
  check('B：网页不能后退时回到主界面', multi || !open, { open })

  // ---- 6. 日志 ----
  await focus('real')
  const fs = await import('node:fs')
  const path = await import('node:path')
  const logFile = path.join(ctx.dataDir, 'logs', 'main.log')
  const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : ''
  const rejected = logText.split('\n').filter((l) => l.includes('[gamepad] rejected'))
  check('main.log 里没有 [gamepad] rejected', rejected.length === 0, rejected.slice(0, 3))
}

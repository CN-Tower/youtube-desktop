// G 键最大化 / 退出最大化的验证场景（docs/youtube-desktop.md 7.16）：播放页、主界面、内置浏览器（壳页和内容页）
// 按 G 切换所在窗口的最大化，长按只切一次，输入框里不响应；小窗、全屏时不响应。
// 单窗口模式下三者都在主窗口上，作用于主窗口；多窗口模式作用于各自的窗口。
// 主页面、播放页用 page.keyboard（CDP，preload 的捕获监听收得到）；浏览器页由主进程的 before-input-event 处理，
// 用 webContents.sendInputEvent 发键。全屏用"把宿主窗口的 isFullScreen 换成返回 true"模拟，不真的切桌面空间
export async function run({ app, main, player, sleep, ev, check, opt }) {
  const single = opt.mode === 'single'
  const mainWin = await app.browserWindow(main)
  const playerWin = single ? mainWin : await app.browserWindow(player)
  const state = (win) => win.evaluate((bw) => ({ maximized: bw.isMaximized(), bounds: bw.getBounds() }))
  const press = async (page, key = 'g') => {
    await page.keyboard.press(key)
    await sleep(1200)
  }
  /** 主进程发键：经过 before-input-event，用于没有 preload 的浏览器内容页和壳页 */
  const sendKey = async (urlPart, keyCode = 'g') => {
    await app.evaluate(({ webContents }, a) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes(a.urlPart))
      if (!wc) return
      wc.sendInputEvent({ type: 'keyDown', keyCode: a.keyCode })
      wc.sendInputEvent({ type: 'char', keyCode: a.keyCode })
      wc.sendInputEvent({ type: 'keyUp', keyCode: a.keyCode })
    }, { urlPart, keyCode })
    await sleep(1200)
  }
  /** 先确认窗口没有最大化，测完退回去，保证下一步从同样的状态开始 */
  const ensureNormal = async (win) => {
    if ((await state(win)).maximized) {
      await win.evaluate((bw) => bw.unmaximize())
      await sleep(1200)
    }
  }
  const htmlHas = (page, cls) => ev(page, (c) => document.documentElement.classList.contains(c), cls)

  // 1. 播放页（单窗口铺满主窗口 / 多窗口播放窗口）：G 最大化，再按 G 退出
  await ensureNormal(playerWin)
  await press(player)
  let s = await state(playerWin)
  check('播放页 G：所在窗口最大化', s.maximized, s)
  await press(player)
  s = await state(playerWin)
  check('播放页再按 G：退出最大化', !s.maximized, s)

  // 2. 长按（重复的 keydown）只切一次
  await player.keyboard.down('g')
  await sleep(80)
  await player.keyboard.down('g')
  await sleep(80)
  await player.keyboard.down('g')
  await player.keyboard.up('g')
  await sleep(1200)
  s = await state(playerWin)
  check('播放页长按 G：只切换一次（最大化）', s.maximized, s)
  await ensureNormal(playerWin)

  // 3. 全屏时不响应（模拟：宿主窗口 isFullScreen 返回 true，页面照常发 IPC，主进程拦下）
  await playerWin.evaluate((bw) => (bw.isFullScreen = () => true))
  await press(player)
  s = await state(playerWin)
  check('全屏时 G：不最大化', !s.maximized, s)
  await playerWin.evaluate((bw) => delete bw.isFullScreen)

  // 4. 小窗时不响应；多窗口模式下主窗口不受播放窗口小窗的影响
  await press(player, 's')
  await sleep(1500)
  const mini = await htmlHas(player, 'ytdc-mini')
  check('前提：S 进入小窗', mini === true, mini)
  const miniBefore = await state(playerWin)
  await press(player)
  const miniAfter = await state(playerWin)
  check(
    '小窗 G：不最大化、尺寸不变',
    !miniAfter.maximized && JSON.stringify(miniAfter.bounds) === JSON.stringify(miniBefore.bounds),
    { before: miniBefore.bounds, after: miniAfter.bounds },
  )
  if (!single) {
    await ensureNormal(mainWin)
    await press(main)
    s = await state(mainWin)
    check('多窗口：播放窗口小窗时主界面 G 照常最大化主窗口', s.maximized, s)
    await ensureNormal(mainWin)
  }
  await press(player, 'Escape')
  await sleep(1500)
  check('前提：Esc 退出小窗', (await htmlHas(player, 'ytdc-mini')) === false)
  await ensureNormal(playerWin)

  // 5. 回到主界面（单窗口为右下角悬浮窗）：主界面 G 最大化主窗口
  await press(player, 'a')
  await sleep(1500)
  await ensureNormal(mainWin)
  await press(main)
  s = await state(mainWin)
  check('主界面 G：主窗口最大化', s.maximized, s)
  await press(main)
  s = await state(mainWin)
  check('主界面再按 G：退出最大化', !s.maximized, s)

  // 6. 输入框里不响应：主界面搜索框
  const focused = await ev(main, () => {
    const input = document.querySelector('input[name="search_query"]')
    if (!input) return false
    input.focus()
    return document.activeElement === input
  })
  if (focused === true) {
    await press(main)
    s = await state(mainWin)
    const value = await ev(main, () => document.querySelector('input[name="search_query"]')?.value)
    check('搜索框里按 G：不最大化，字母输入到搜索框', !s.maximized && /g/i.test(String(value)), { maximized: s.maximized, value })
    await ev(main, () => {
      const input = document.querySelector('input[name="search_query"]')
      if (input) input.value = ''
      input?.blur()
    })
    await ensureNormal(mainWin)
  } else console.log('SKIP 搜索框：没有找到 input[name="search_query"]')

  // 6b. 设置 modal 打开时由 modal 的按键处理接管：焦点不在文本输入位置时 G 照常生效。
  // 打开"快捷键"分组，--shots 时截图确认列表里有 G
  await mainWin.evaluate((bw) => bw.webContents.send('settings:open', { tab: 'shortcuts' }))
  await sleep(1500)
  if (opt.shots) await main.screenshot({ path: `${opt.shots}/settings-shortcuts.png` })
  await press(main)
  s = await state(mainWin)
  check('设置 modal 打开时 G：主窗口最大化', s.maximized, s)
  await press(main)
  s = await state(mainWin)
  check('设置 modal 打开时再按 G：退出最大化', !s.maximized, s)
  await press(main, 'Escape')
  await ensureNormal(mainWin)

  // 7. 单窗口：焦点在悬浮窗里按 G 也算在主界面上，最大化主窗口，悬浮窗跟着贴到右下角
  if (single) {
    const float = await htmlHas(player, 'ytdc-float')
    check('前提：播放页是悬浮窗', float === true, float)
    // 悬浮窗到主窗口右边、下边的距离（右边让出了右下角悬浮按钮和滚动条），最大化前后应该不变
    const floatOffset = () =>
      mainWin.evaluate((bw) => {
        const { width, height } = bw.getContentBounds()
        const view = bw.contentView.children.find((v) => /\/(watch|shorts|live)/.test(v.webContents?.getURL() ?? ''))
        const b = view?.getBounds()
        return b ? { right: width - b.x - b.width, bottom: height - b.y - b.height, width: b.width, height: b.height } : null
      })
    const before = await floatOffset()
    await press(player)
    s = await state(mainWin)
    const after = await floatOffset()
    const same = !!before && JSON.stringify(before) === JSON.stringify(after)
    check('悬浮窗 G：主窗口最大化，悬浮窗留在右下角原来的位置', s.maximized && same, { maximized: s.maximized, before, after })
    await press(player)
    s = await state(mainWin)
    check('悬浮窗再按 G：退出最大化', !s.maximized, s)
    await ensureNormal(mainWin)
  }

  // 8. 内置浏览器：壳页（header）和内容页按 G 都切换浏览器页所在的窗口
  await ev(main, () => window.open('https://example.com/'))
  let shell = null
  for (let i = 0; i < 30 && !shell; i++) {
    await sleep(500)
    shell = app.windows().find((p) => p.url().endsWith('/browser.html'))
  }
  let contentReady = false
  for (let i = 0; i < 30 && !contentReady; i++) {
    await sleep(500)
    contentReady = await app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().some((w) => w.getURL().startsWith('https://example.com/') && !w.isLoading()),
    )
  }
  check('前提：内置浏览器打开了 example.com', !!shell && contentReady, { shell: !!shell, contentReady })
  if (!shell || !contentReady) return
  const browserWin = single ? mainWin : await app.browserWindow(shell)
  await ensureNormal(browserWin)
  await sendKey('/browser.html')
  s = await state(browserWin)
  check('浏览器壳页 G：所在窗口最大化', s.maximized, s)
  await sendKey('https://example.com/')
  s = await state(browserWin)
  check('浏览器内容页 G：退出最大化', !s.maximized, s)
  await sendKey('https://example.com/')
  s = await state(browserWin)
  check('浏览器内容页再按 G：最大化', s.maximized, s)
  await ensureNormal(browserWin)
  // 内容页焦点在输入框里：不切换
  await app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://example.com/'))
    return wc?.executeJavaScript(`(() => { const i = document.createElement('input'); document.body.prepend(i); i.focus(); return true })()`)
  })
  await sendKey('https://example.com/')
  s = await state(browserWin)
  check('浏览器内容页输入框里按 G：不最大化', !s.maximized, s)
  await ensureNormal(browserWin)
  if (single) await shell.click('.ytdc-bh-close').catch(() => {})
  await sleep(1000)
}

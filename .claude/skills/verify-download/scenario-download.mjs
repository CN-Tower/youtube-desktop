// 下载功能的验证场景（用法见同目录 SKILL.md）：组件安装、画质弹层、下载、进度、管理页、本地播放、ytdc-media 的访问控制、删除
import fs from 'node:fs'
import path from 'node:path'

const VIDEO = 'aqz-KE-bpKQ'

export async function run(ctx) {
  const { app, main, player, sleep, ev, check, shot, opt } = ctx
  const svc = (fn, arg) => app.evaluate(fn, arg).catch((e) => ({ error: String(e) }))
  const tasks = () => svc(() => globalThis.__ytdcDownloads.tasks())
  const comp = () => svc(() => globalThis.__ytdcDownloads.componentsState())
  const shotOf = async (page, name) => {
    if (opt.shots) await page.screenshot({ path: path.join(opt.shots, `${name}.png`) }).catch(() => {})
  }

  // 0. 主界面 masthead 的下载按钮一直显示（还没有任何下载时也在），是描边图标
  const mb0 = await ev(main, () => {
    const b = document.querySelector('.ytdc-nav-btn[data-action="downloads"]')
    return b && { hidden: b.hidden, display: getComputedStyle(b).display, title: b.title }
  })
  check('主界面下载按钮一直显示', !!mb0 && !mb0.hidden && mb0.display !== 'none', mb0)

  // 1. header 的下载按钮
  const btn = await ev(player, () => {
    const b = document.querySelector('.ytdc-ph-download')
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { hidden: b.hidden, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }
  })
  check('播放页 header 有下载按钮', !!btn && !btn.hidden, btn)
  if (!btn) return

  // 2. 打开弹层：组件未安装
  await player.mouse.click(btn.x, btn.y)
  await sleep(1500)
  const open1 = await ev(player, () => document.getElementById('ytdc-download-popover')?.matches(':popover-open') ?? false)
  check('点击后画质弹层打开', open1 === true)
  await shotOf(player, '01-popover-missing')
  const c0 = await comp()
  // 弹层打开时主进程向上游（GitHub、ffmpeg.martin-riedl.de）查版本和体积，等它查完
  let cs = c0
  for (let i = 0; i < 20 && !cs.downloadSize; i++) {
    await sleep(1000)
    cs = await comp()
  }
  check('组件状态为 missing 且从上游拿到了体积', cs.status === 'missing' && cs.downloadSize > 0, { status: cs.status, size: cs.downloadSize, error: cs.error })

  // 3. 安装组件（从主进程调用，和点"下载组件"同一个入口）
  const t0 = Date.now()
  const installing = svc(() => globalThis.__ytdcDownloads.components.install())
  await sleep(4000)
  await shotOf(player, '02-popover-installing')
  const ok = await installing
  const c1 = await comp()
  check('组件安装成功', ok === true && c1.status === 'ready', { ok, status: c1.status, versions: c1.versions, ms: Date.now() - t0, error: c1.error })
  await player.keyboard.press('Escape')
  await sleep(500)

  // 4. 再打开弹层：探测结果
  await player.mouse.click(btn.x, btn.y)
  await sleep(9000)
  await shotOf(player, '03-popover-qualities')
  await player.keyboard.press('Escape')

  // 5. 下载 360p
  const start = await svc((_e, u) => globalThis.__ytdcDownloads.start({ url: u, quality: '360' }), `https://www.youtube.com/watch?v=${VIDEO}&list=PLx&t=30`)
  check('download:start 360p', start.ok === true, start)
  // 下载中打开弹层：左边封面、进度条、暂停按钮（弹层在 closed Shadow DOM 里，只截图看；暂停 / 继续 / 删除走同一个 download:control）
  await sleep(3000)
  await player.mouse.click(btn.x, btn.y)
  await sleep(1500)
  await shotOf(player, '03b-popover-active')
  await player.keyboard.press('Escape')
  let sawRing = false
  let sawProgress = 0
  let last = null
  for (let i = 0; i < 240; i++) {
    await sleep(1000)
    const list = await tasks()
    last = Array.isArray(list) ? list.find((x) => x.id === start.id) : null
    const ring = await ev(player, () => document.querySelector('.ytdc-ph-download')?.classList.contains('ytdc-dl-busy'))
    if (ring) sawRing = true
    if (last?.progress) sawProgress = Math.max(sawProgress, last.progress)
    if (i === 4) await shotOf(player, '04-ring')
    if (!last || last.state === 'done' || last.state === 'failed') break
  }
  check('360p 下载完成', last?.state === 'done', last && { state: last.state, error: last.error, detail: last.errorDetail })
  check('下载中按钮显示进度环', sawRing)
  check('收到过进度', sawProgress > 0, sawProgress)
  check('记录带标题、频道、宽高', !!last?.title && !!last?.channel && last?.height === 360, last && { title: last.title, channel: last.channel, w: last.width, h: last.height, size: last.fileSize })
  check('有本地缩略图', last?.hasThumb === true)
  if (last?.state !== 'done') return

  // 6. 主界面的下载按钮和下载列表
  await svc(() => globalThis.__ytdcPlayers().goMain())
  await sleep(2500)
  const mbtn = await ev(main, () => {
    const b = document.querySelector('.ytdc-nav-btn[data-action="downloads"]')
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { hidden: b.hidden, x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  check('主界面 masthead 有下载按钮', !!mbtn && !mbtn.hidden, mbtn)
  if (mbtn) {
    const before = await ev(main, () => location.href)
    await main.mouse.click(mbtn.x, mbtn.y)
    await sleep(1500)
    const modal = await ev(main, () => {
      const h = document.getElementById('ytdc-downloads-host')
      return { open: !!h && h.style.display !== 'none', url: location.href, locked: document.documentElement.classList.contains('ytdc-modal-open'), pressed: document.querySelector('.ytdc-nav-btn[data-action="downloads"]')?.getAttribute('aria-pressed') }
    })
    check('点主界面下载按钮打开下载管理 modal，不离开 YouTube 页面', modal.open && modal.url === before && modal.locked, modal)
    await shotOf(main, '06-downloads-modal')
    await main.keyboard.press('Escape')
    await sleep(800)
    const closed = await ev(main, () => document.getElementById('ytdc-downloads-host')?.style.display === 'none' && !document.documentElement.classList.contains('ytdc-modal-open'))
    check('Esc 关闭下载管理 modal', closed === true)
  }

  // 7. 从别的入口打开（通知、播放页弹层的"下载管理"）：主进程推送 download:open，带定位
  await svc((_e, id) => globalThis.__ytdcOpenDownloads(id, 'bubble'), start.id)
  await sleep(2000)
  const opened = await ev(main, () => document.getElementById('ytdc-downloads-host')?.style.display === 'block')
  check('主进程推送打开下载管理 modal', opened === true)
  await main.keyboard.press('Escape')

  // 8. 本地播放
  const play = await svc((_e, id) => globalThis.__ytdcDownloads.play(id), start.id)
  check('download:play', play.ok === true, play)
  let local = null
  for (let i = 0; i < 30; i++) {
    await sleep(500)
    local = app.windows().find((p) => /local-player\.html/.test(p.url()))
    if (local) break
  }
  check('播放页加载本地播放页', !!local, local?.url())
  if (local) {
    await sleep(3000)
    const v = await ev(local, () => {
      const v = document.querySelector('video')
      return v && { src: v.currentSrc.replace(/play\/.*/, 'play/<token>'), ready: v.readyState, dur: v.duration, seekEnd: v.seekable.length ? v.seekable.end(0) : 0, paused: v.paused, w: v.videoWidth, title: document.title }
    })
    check('本地视频能加载', v?.ready >= 2 && v?.src?.startsWith('ytdc-media://play/'), v)
    check('seekable 覆盖整个视频（Range 生效）', v?.seekEnd > 600, v?.seekEnd)
    await ev(local, () => { document.querySelector('video').currentTime = 300 })
    await sleep(2000)
    const after = await ev(local, () => ({ t: document.querySelector('video').currentTime, ready: document.querySelector('video').readyState }))
    check('拖动到 300s 后从那里继续', after.t >= 299 && after.ready >= 2, after)
    await shotOf(local, '07-local-player')
    // 本地页面拿不到别的令牌：伪造的令牌返回 404（video error）
    const forged = await ev(local, () => new Promise((resolve) => {
      const v = document.createElement('video')
      v.onerror = () => resolve('error')
      v.onloadedmetadata = () => resolve('loaded')
      v.src = 'ytdc-media://play/AAAAAAAAAAAAAAAAAAAAAA'
      setTimeout(() => resolve('timeout'), 4000)
    }))
    check('伪造令牌加载失败', forged === 'error', forged)
    // S 进入小窗、Esc 退出
    await local.keyboard.press('s')
    await sleep(2500)
    const mini = await ev(local, () => document.documentElement.classList.contains('ytdc-mini') && !!document.querySelector('.ytdc-fill-player'))
    check('本地播放页 S 进入小窗', mini === true)
    await shotOf(local, '08-local-mini')
    await local.keyboard.press('Escape')
    await sleep(2500)
    // 保存进度
    await ev(local, () => document.querySelector('video').pause())
    await sleep(1000)
    const rec = (await tasks()).find((x) => x.id === start.id)
    check('暂停后保存了播放进度', rec?.positionSec >= 295, rec?.positionSec)
  }

  // 9. 主窗口（主分区）里请求 ytdc-media 直接失败
  await svc(() => globalThis.__ytdcPlayers().goMain())
  await sleep(1500)
  const mainMedia = await ev(main, () => new Promise((resolve) => {
    const v = document.createElement('video')
    v.onerror = () => resolve('error')
    v.onloadedmetadata = () => resolve('loaded')
    v.src = 'ytdc-media://play/AAAAAAAAAAAAAAAAAAAAAA'
    setTimeout(() => resolve('timeout'), 4000)
  }))
  check('主分区请求 ytdc-media 失败', mainMedia !== 'loaded', mainMedia)

  // 10. 文件存在，用 ffprobe 看编码
  const file = await svc((_e, id) => globalThis.__ytdcDownloads.library.get(id)?.filePath, start.id)
  check('文件在保存目录里', typeof file === 'string' && fs.existsSync(file), file && path.basename(file))
  ctx.downloadedFile = file
  ctx.recordId = start.id
}

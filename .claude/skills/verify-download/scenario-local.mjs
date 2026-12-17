// 本地播放的状态验证（用法见同目录 SKILL.md）：主题切换后按原进度重新加载、窗口模式切换后续播且保持暂停、
// 悬浮窗和恢复铺满、再次打开同一条记录时续播。需要数据目录里已经有下载完成的记录（scenario-download.mjs 保留的）
export async function run(ctx) {
  const { app, sleep, ev, check, opt } = ctx
  const svc = (fn, arg) => app.evaluate(fn, arg).catch((e) => ({ error: String(e) }))
  const list = await svc(() => globalThis.__ytdcDownloads.tasks())
  const rec = Array.isArray(list) ? list.find((x) => x.state === 'done' && x.kind === 'video' && x.fileExists !== false) : null
  check('有可以播放的已下载视频', !!rec, rec?.id)
  if (!rec) return
  const findLocal = async () => {
    for (let i = 0; i < 40; i++) {
      const p = app.windows().find((w) => w.url().includes(`local-player.html?id=${rec.id}`))
      if (p && (await ev(p, () => (document.querySelector('video')?.readyState ?? 0) >= 2)) === true) return p
      await sleep(500)
    }
    return null
  }
  await svc((_e, id) => globalThis.__ytdcDownloads.play(id), rec.id)
  let local = await findLocal()
  check('打开本地播放页', !!local)
  if (!local) return
  await ev(local, () => {
    const v = document.querySelector('video')
    v.currentTime = 200
    v.pause()
  })
  await sleep(1500)

  // 1. 主题切换：按原进度重新加载（地址带 t），暂停状态保持
  await svc(() => globalThis.__ytdcPlayers().reloadForTheme())
  await sleep(1500)
  local = await findLocal()
  await sleep(2500)
  const r1 = local && (await ev(local, () => ({ url: location.search, t: Math.floor(document.querySelector('video').currentTime), paused: document.querySelector('video').paused })))
  check('主题切换后从原进度继续', r1 && /t=200s/.test(r1.url) && r1.t >= 199 && r1.t <= 202, r1)
  check('主题切换后保持暂停', r1?.paused === true, r1)

  // 2. 回到主界面（单窗口为悬浮窗）再恢复铺满
  await svc(() => globalThis.__ytdcPlayers().goMain())
  await sleep(2000)
  const f = await ev(local, () => ({ float: document.documentElement.classList.contains('ytdc-float'), fill: !!document.querySelector('.ytdc-local-stage.ytdc-fill-player') }))
  check('回到主界面后本地播放页进入悬浮窗', opt.mode !== 'single' || (f.float && f.fill), f)
  if (opt.shots) await local.screenshot({ path: `${opt.shots}/11-local-float.png` }).catch(() => {})
  await svc(() => globalThis.__ytdcPlayers().restore())
  await sleep(2000)
  const f2 = await ev(local, () => document.documentElement.classList.contains('ytdc-float'))
  check('悬浮窗恢复铺满', f2 === false)

  // 3. 窗口模式切换：续播位置、保持暂停（窗口模式切换只能走 window-mode:set，这里调同一个 PlayerManager）
  const target = opt.mode === 'single' ? 'multi' : 'single'
  const sw = await svc((_e, m) => globalThis.__ytdcSwitchMode(m), target)
  check('切换窗口模式', sw?.ok === true, sw)
  await sleep(2000)
  local = await findLocal()
  await sleep(2500)
  const r2 = local && (await ev(local, () => ({ t: Math.floor(document.querySelector('video').currentTime), paused: document.querySelector('video').paused })))
  check('窗口模式切换后从原进度继续且保持暂停', r2 && r2.t >= 199 && r2.t <= 202 && r2.paused === true, r2)
  await svc((_e, m) => globalThis.__ytdcSwitchMode(m), opt.mode)
  await sleep(2000)

  // 4. 关闭后再次打开：从保存的进度续播
  await svc(() => globalThis.__ytdcPlayers().closePage())
  await sleep(1500)
  await svc((_e, id) => globalThis.__ytdcDownloads.play(id), rec.id)
  local = await findLocal()
  await sleep(1500)
  const r3 = local && (await ev(local, () => Math.floor(document.querySelector('video').currentTime)))
  check('再次打开时续播', typeof r3 === 'number' && r3 >= 195, r3)
}

// 下载任务控制的验证场景（用法见同目录 SKILL.md）：暂停 / 继续 / 取消、去重、仅音频、播放中删除文件。
// 需要组件已经装好的数据目录（先用 scenario-download.mjs 跑一次并 --data 保留）
import fs from 'node:fs'
import path from 'node:path'

const VIDEO = 'aqz-KE-bpKQ'
const URL = `https://www.youtube.com/watch?v=${VIDEO}`

export async function run(ctx) {
  const { app, sleep, ev, check, opt } = ctx
  const svc = (fn, arg) => app.evaluate(fn, arg).catch((e) => ({ error: String(e) }))
  const tasks = () => svc(() => globalThis.__ytdcDownloads.tasks())
  const task = async (id) => (await tasks()).find?.((x) => x.id === id)
  const dir = await svc(() => globalThis.__ytdcDownloads.saveDir())
  const files = () => fs.readdirSync(dir).filter((n) => n.includes(`[${VIDEO}]`))
  const waitFor = async (id, pred, ms) => {
    for (let i = 0; i < ms / 500; i++) {
      const t = await task(id)
      if (!t || pred(t)) return t
      await sleep(500)
    }
    return task(id)
  }
  const c = await svc(() => globalThis.__ytdcDownloads.componentsState())
  check('组件已安装', c.status === 'ready', c.status)
  if (c.status !== 'ready') return

  // 1. 720p：下载一段后暂停，.part 留在目录里
  const s1 = await svc((_e, u) => globalThis.__ytdcDownloads.start({ url: u, quality: '720' }), URL)
  check('开始 720p', s1.ok === true, s1)
  const dup = await svc((_e, u) => globalThis.__ytdcDownloads.start({ url: u, quality: '720' }), `https://youtu.be/${VIDEO}?t=10`)
  check('同一视频同一画质不重复建任务', dup.ok === true && dup.id === s1.id && dup.existing === true, dup)
  let t1 = await waitFor(s1.id, (t) => (t.progress ?? 0) > 0.15 || t.state === 'failed' || t.state === 'done', 120000)
  check('720p 下载到 15% 以上', (t1?.progress ?? 0) > 0.15, t1 && { state: t1.state, p: t1.progress, phase: t1.phase, err: t1.error })
  await svc((_e, id) => globalThis.__ytdcDownloads.control(id, 'pause'), s1.id)
  t1 = await waitFor(s1.id, (t) => t.state === 'paused', 8000)
  check('暂停后状态为已暂停', t1?.state === 'paused', t1?.state)
  const parts = files().filter((n) => n.endsWith('.part'))
  check('暂停后 .part 文件还在', parts.length > 0, files())
  const partSize = parts.length ? fs.statSync(path.join(dir, parts[0])).size : 0

  // 2. 继续：从断点续传（.part 变大，不从头开始）
  await svc((_e, id) => globalThis.__ytdcDownloads.control(id, 'resume'), s1.id)
  t1 = await waitFor(s1.id, (t) => t.state === 'running' && t.phase !== 'extract' && (t.progress ?? 0) > 0, 60000)
  await sleep(3000)
  const parts2 = files().filter((n) => n.endsWith('.part'))
  const partSize2 = parts2.length ? fs.statSync(path.join(dir, parts2[0])).size : 0
  check('继续后续传（.part 比暂停时大）', partSize2 > partSize, { partSize, partSize2, state: t1?.state, p: t1?.progress })

  // 3. 取消：结束进程，删除中间文件
  await svc((_e, id) => globalThis.__ytdcDownloads.control(id, 'cancel'), s1.id)
  t1 = await waitFor(s1.id, (t) => t.state === 'canceled', 10000)
  await sleep(1000)
  check('取消后状态为已取消', t1?.state === 'canceled', t1?.state)
  // 完成的文件（含再次下载的" (2)"）不算中间文件
  const finished = (n) => /\](?: \(\d+\))?\.(mp4|m4a|mp3)$/.test(n)
  const left = files().filter((n) => !finished(n))
  check('取消后没有残留中间文件', left.length === 0, left)

  // 3b. 下载中删除（播放页弹层的删除按钮）：结束进程、删中间文件、记录移除
  const s3 = await svc((_e, u) => globalThis.__ytdcDownloads.start({ url: u, quality: '480' }), URL)
  await waitFor(s3.id, (t) => (t.progress ?? 0) > 0.05 || t.state === 'failed', 90000)
  await svc((_e, id) => globalThis.__ytdcDownloads.control(id, 'delete'), s3.id)
  let gone = false
  for (let i = 0; i < 20 && !gone; i++) {
    await sleep(500)
    gone = !(await task(s3.id))
  }
  await sleep(500)
  check('下载中删除后记录移除', gone)
  const left3 = files().filter((n) => !finished(n))
  check('删除后没有残留中间文件', left3.length === 0, left3)

  // 4. 仅音频 M4A
  const s2 = await svc((_e, u) => globalThis.__ytdcDownloads.start({ url: u, quality: 'audio-m4a' }), URL)
  let t2 = await waitFor(s2.id, (t) => t.state === 'done' || t.state === 'failed', 180000)
  check('M4A 下载完成', t2?.state === 'done', t2 && { state: t2.state, err: t2.error, detail: t2.errorDetail })
  const f2 = await svc((_e, id) => globalThis.__ytdcDownloads.library.get(id)?.filePath, s2.id)
  check('M4A 文件扩展名正确', typeof f2 === 'string' && f2.endsWith('.m4a') && fs.existsSync(f2), f2 && path.basename(f2))
  check('M4A 记录为音频', t2?.kind === 'audio')

  // 5. 播放 M4A：本地播放页，没有画面，封面作为 poster
  if (t2?.state === 'done') {
    await svc((_e, id) => globalThis.__ytdcDownloads.play(id), s2.id)
    let local = null
    for (let i = 0; i < 30 && !local; i++) {
      await sleep(500)
      local = app.windows().find((p) => p.url().includes(`local-player.html?id=${s2.id}`))
    }
    await sleep(3000)
    const v = local && (await ev(local, () => {
      const v = document.querySelector('video')
      return { ready: v.readyState, w: v.videoWidth, poster: v.poster.slice(0, 22), audio: document.getElementById('ytdc-local')?.classList.contains('ytdc-local-audio') }
    }))
    check('M4A 在本地播放页播放', v?.ready >= 2 && v?.w === 0 && v?.audio === true, v)
    if (opt.shots && local) await local.screenshot({ path: path.join(opt.shots, '10-local-audio.png') })

    // 6. 播放中删除文件：先关闭本地播放页，再移到废纸篓
    const del = await svc((_e, id) => globalThis.__ytdcDownloads.deleteFile(id), s2.id)
    check('删除正在播放的文件', del.ok === true, del)
    check('文件已不在原处', !fs.existsSync(f2))
    const opened = await svc(() => globalThis.__ytdcPlayers().state.opened)
    check('删除前关闭了播放页', opened === false, opened)
    check('记录已移除', !(await task(s2.id)))
  }
}

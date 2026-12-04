import fs from 'node:fs'
import { _electron as electron } from 'playwright'

const dir = '/tmp/ytdc-theater-inspect'
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(
  dir + '/config.json',
  JSON.stringify({
    settings: {
      version: 2,
      windowMode: 'multi',
      closeMainWindow: 'tray',
      mainTheme: 'light',
      playerTheme: 'follow',
      launchAtLogin: false,
      disableGpu: false,
      language: 'zh',
      proxy: { mode: 'custom', url: 'http://127.0.0.1:7890' },
    },
    windowState: {},
  }),
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ev = (p, fn, ...a) => p.evaluate(fn, ...a).catch(() => null)
const app = await electron.launch({
  args: ['.'],
  cwd: process.cwd(),
  env: { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: dir },
  timeout: 30000,
})
try {
  const main = await app.firstWindow({ timeout: 30000 })
  for (let i = 0; i < 100; i++) {
    const s = await ev(main, () => ({ url: location.href, nav: !!document.getElementById('ytdc-nav') }))
    if (s?.url?.startsWith('https://www.youtube.com') && s.nav) break
    await sleep(500)
  }
  await main.evaluate(() => {
    location.href = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'
  })
  let player = null
  for (let i = 0; i < 80; i++) {
    await sleep(500)
    player = app.windows().find((p) => p !== main && p.url().includes('/watch'))
    if (player) {
      const ready = await player.evaluate(() => !!document.getElementById('ytdc-player-header')).catch(() => false)
      if (ready) break
    }
  }
  await sleep(2500)
  console.log('buttons', await ev(player, () => ({ size: !!document.querySelector('.ytp-size-button'), mini: !!document.querySelector('.ytp-miniplayer-button'), theater: document.querySelector('ytd-watch-flexy')?.hasAttribute('theater'), attrs: document.querySelector('ytd-watch-flexy') ? [...document.querySelector('ytd-watch-flexy').attributes].map(a=>a.name) : [] })))
  await player.evaluate(() => document.querySelector('.ytp-size-button')?.click()).catch(() => {})
  await sleep(2500)
  console.log('after click', await ev(player, () => ({ size: !!document.querySelector('.ytp-size-button'), theater: document.querySelector('ytd-watch-flexy')?.hasAttribute('theater'), attrs: document.querySelector('ytd-watch-flexy') ? [...document.querySelector('ytd-watch-flexy').attributes].map(a=>a.name) : [], theaterContainer: !!document.querySelector('#player-theater-container') })))
  if (!(await ev(player, () => document.querySelector('ytd-watch-flexy')?.hasAttribute('theater')))) {
    await player.evaluate(() => { const f = document.querySelector('ytd-watch-flexy'); if (f) f.setAttribute('theater',''); }).catch(()=>{})
    await sleep(1500)
    console.log('after attr', await ev(player, () => ({ theater: document.querySelector('ytd-watch-flexy')?.hasAttribute('theater'), theaterContainer: !!document.querySelector('#player-theater-container'), player: (() => { const e=document.querySelector('#player-container'); const r=e?.getBoundingClientRect(); return r?{w:r.width,h:r.height,y:r.y}:null })() })))
  }
  const info = await player.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const b = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return { sel, x: b.x, y: b.y, w: b.width, h: b.height, bg: cs.backgroundColor, pos: cs.position, mt: cs.marginTop, pt: cs.paddingTop }
    }
    const v = document.querySelector('#movie_player video')
    const f = document.querySelector('ytd-watch-flexy')
    return {
      viewport: { w: innerWidth, h: innerHeight },
      theater: f?.hasAttribute('theater'),
      attrs: f ? [...f.attributes].map((a) => a.name) : [],
      header: r('#ytdc-player-header'),
      flexy: r('ytd-watch-flexy'),
      theaterContainer: r('#player-theater-container'),
      playerContainer: r('#player-container'),
      moviePlayer: r('#movie_player'),
      video: r('#movie_player video'),
      videoSize: v ? { w: v.videoWidth, h: v.videoHeight } : null,
      body: r('body'),
      pageManager: r('ytd-page-manager'),
    }
  })
  console.log(JSON.stringify(info, null, 2))
  const shot = await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('/watch'))
    return w ? (await w.capturePage()).toPNG().toString('base64') : null
  })
  if (shot) fs.writeFileSync('/tmp/theater.png', Buffer.from(shot, 'base64'))
} finally {
  await app.close()
  fs.rmSync(dir, { recursive: true, force: true })
}

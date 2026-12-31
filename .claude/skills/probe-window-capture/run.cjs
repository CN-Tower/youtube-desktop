// 由 Node 启动仓库锁定的 Electron。只截自己创建的色块页，退出后删除临时分区。
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { spawnSync } = require('node:child_process')
const { setTimeout: sleep } = require('node:timers/promises')

if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'ytdc-capture-'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const result = spawnSync(require('electron'), [`--user-data-dir=${dir}`, __filename], { env, stdio: 'inherit', timeout: 30000 })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
} else {
  const { app } = require('electron')
  if (process.platform === 'darwin') app.setActivationPolicy('accessory')
  app.whenReady().then(probe).then(() => app.exit(0), (error) => {
    console.error(error)
    app.exit(1)
  })
}

const page = (color) => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><body style="margin:0;background:${color}">`)
const prefs = { sandbox: true, contextIsolation: true, nodeIntegration: false }
const twoFrames = 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'

// getSize() 和实际像素数可能不同。用 PNG 的 IHDR 取宽高，直接比较同机的原始字节，不预设通道顺序。
async function sample(label, source, scale) {
  const image = await source.capturePage(undefined, { stayHidden: true, stayAwake: false })
  if (image.isEmpty()) {
    console.log(label, 'empty')
    return null
  }
  const scaleFactor = image.getScaleFactors().includes(scale) ? scale : image.getScaleFactors()[0]
  const png = image.toPNG({ scaleFactor })
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const bytes = image.toBitmap({ scaleFactor })
  if (bytes.length !== width * height * 4) throw new Error(`${label}: unexpected bitmap size`)
  const pixel = (x, y) => {
    const i = (Math.floor(y * height) * width + Math.floor(x * width)) * 4
    return bytes.subarray(i, i + 4).toString('hex')
  }
  const info = { scaleFactor, size: image.getSize(), width, height, corner: pixel(0.1, 0.8), center: pixel(0.5, 0.5) }
  console.log(label, JSON.stringify(info))
  return info
}

async function probe() {
  const { BrowserWindow, WebContentsView, screen, app } = require('electron')
  const options = { show: false, focusable: false, skipTaskbar: true, width: 320, height: 200, useContentSize: true }
  const win = new BrowserWindow({ ...options, titleBarStyle: 'hidden', webPreferences: prefs })
  win.setIgnoreMouseEvents(true)
  const wc = win.webContents
  const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor
  console.log('environment', process.platform, process.arch, process.versions.electron, 'scale', scale, 'gpu', app.isHardwareAccelerationEnabled())
  await wc.loadURL(page('#ff0000'))
  win.showInactive()
  await wc.executeJavaScript(twoFrames)
  console.log('children before attach', win.contentView.children.length)
  const red = (await sample('base', wc, scale))?.center
  const child = new WebContentsView({ webPreferences: prefs })
  win.contentView.addChildView(child)
  child.setBounds({ x: 80, y: 50, width: 160, height: 100 })
  await child.webContents.loadURL(page('#0000ff'))
  await child.webContents.executeJavaScript(twoFrames)
  console.log('children after attach', win.contentView.children.length)
  const blue = (await sample('child', child.webContents, scale))?.center
  if (!red || !blue || red === blue) throw new Error('色块基准无效')
  for (const [label, source] of [['BrowserWindow', win], ['webContents', wc]]) {
    const center = (await sample(label, source, scale))?.center
    console.log(label, center === red ? 'base only' : center === blue ? 'includes child' : 'unknown')
  }
  win.contentView.removeChildView(child)
  child.webContents.close()
  await wc.executeJavaScript(twoFrames)
  win.hide()
  await sleep(100)
  await wc.executeJavaScript(`document.body.style.background = '#00ff00'`)
  await sleep(100)
  const hidden = await sample('hidden', wc, scale)
  const throttling = wc.getBackgroundThrottling()
  wc.setBackgroundThrottling(false)
  wc.invalidate()
  const ready = await Promise.race([wc.executeJavaScript(twoFrames), sleep(500, false)])
  const updated = await sample('hidden-unthrottled', wc, scale)
  console.log('two frames', ready, 'visibilityState', await wc.executeJavaScript('document.visibilityState'))
  console.log('visible after capture', win.isVisible())
  win.showInactive()
  wc.setBackgroundThrottling(throttling)
  await wc.executeJavaScript(twoFrames)
  const green = (await sample('green reference', wc, scale))?.center
  if (!green || green === red || green === blue) throw new Error('重新显示后没有取得绿色基准')
  console.log('matches new frame', { hidden: hidden?.center === green, unthrottled: updated?.center === green })
  win.hide()

  const overlay = new BrowserWindow({
    ...options,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    hasShadow: false,
    webPreferences: { ...prefs, backgroundThrottling: false },
  })
  overlay.setIgnoreMouseEvents(true)
  await overlay.loadURL(page('transparent'))
  const gl = await overlay.webContents.executeJavaScript(`(() => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 200
    document.body.append(c)
    const gl = c.getContext('webgl2', { alpha: true })
    if (!gl) return null
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(80, 50, 160, 100)
    gl.clearColor(1, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return { alpha: gl.getContextAttributes().alpha, maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) }
  })()`)
  console.log('webgl2', gl)
  if (gl) {
    await overlay.webContents.executeJavaScript(twoFrames)
    const before = await sample('overlay-hidden', overlay.webContents, scale)
    win.showInactive()
    overlay.showInactive()
    try {
      overlay.moveAbove(win.getMediaSourceId())
      console.log('moveAbove returned')
    } catch (error) {
      console.log('moveAbove failed', error.message)
    }
    await overlay.webContents.executeJavaScript(twoFrames)
    const after = await sample('overlay-shown', overlay.webContents, scale)
    console.log('transparent corner and red center', [before, after].every((s) => s?.corner === '00000000' && s.center === red))
    console.log('overlay focused', overlay.isFocused())
    win.hide()
    await sleep(50)
    console.log('overlay visible after hiding source', overlay.isVisible())
  }
  overlay.destroy()
  win.destroy()
}

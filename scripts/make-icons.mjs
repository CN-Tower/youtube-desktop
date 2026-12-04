// 生成占位图标（自绘，不使用 YouTube 的 logo）：靛蓝渐变圆角方块 + 白色圆形 + 渐变色播放三角。
// 用法：node scripts/make-icons.mjs  → build/icon.png（1024）、build/tray.png（32）
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const TOP = [99, 102, 241] // #6366f1
const BOTTOM = [30, 41, 99] // #1e2963

// 单位坐标 [0,1] 下的形状。macOS 图标按惯例四周留白（内容约占 824/1024）
function sample(x, y, withMargin) {
  const m = withMargin ? 100 / 1024 : 0
  const s = 1 - 2 * m
  const u = (x - m) / s, v = (y - m) / s
  if (u < 0 || v < 0 || u > 1 || v > 1) return null
  // 圆角方块（超椭圆近似）
  const r = 0.225
  const dx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0)
  const dy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0)
  if (dx * dx + dy * dy > r * r) return null
  let col = mix(TOP, BOTTOM, v)
  // 白色圆
  const cx = u - 0.5, cy = v - 0.5
  const d = Math.hypot(cx, cy)
  if (d < 0.3) {
    col = [255, 255, 255]
    // 播放三角（指向右），颜色取背景渐变
    const px = cx + 0.025
    const tri = px > -0.1 && px < 0.15 && Math.abs(cy) < (0.15 - px) * 0.62
    if (tri) col = mix(TOP, BOTTOM, 0.35 + v * 0.4)
  }
  return col
}

function render(size, withMargin, ss = 4) {
  const buf = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = sample((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size, withMargin)
        if (c) { r += c[0]; g += c[1]; b += c[2]; a++ }
      }
      const i = (y * size + x) * 4
      if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; buf[i + 3] = (a / (ss * ss)) * 255 }
    }
  }
  return png(size, buf)
}

mkdirSync(join(root, 'build'), { recursive: true })
writeFileSync(join(root, 'build/icon.png'), render(1024, true, 3))
writeFileSync(join(root, 'build/tray.png'), render(32, false, 8))
console.log('icons written to build/')

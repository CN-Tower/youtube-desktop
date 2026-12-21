import { mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, existsSync, lstatSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { extractEntries, extractZip, unzipFile } from '../../src/main/update/archive'

/** 测试用的最小 zip：deflate 或 store，Unix 权限位写进外部属性（specs/2026-12-17-download-videos.md 6.5） */
interface Entry {
  name: string
  data?: Buffer | string
  /** st_mode，默认普通文件 0644 */
  mode?: number
  store?: boolean
}

function makeZip(entries: Entry[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    const data = Buffer.from(e.data ?? '')
    const body = e.store ? data : deflateRawSync(data)
    const method = e.store ? 0 : 8
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, body)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE((3 << 8) | 20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + body.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

let root = ''
test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ytdc-archive-'))
})
test.afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

test('extractZip restores files, directories, executable bits and in-tree symlinks', async () => {
  const zip = makeZip([
    { name: '_internal/', mode: 0o040755 },
    { name: '_internal/lib.txt', data: 'library' },
    { name: 'yt-dlp_macos', data: '#!/bin/sh\necho ok\n', mode: 0o100755 },
    { name: 'stored.bin', data: 'raw', store: true },
    { name: '_internal/Current', data: 'lib.txt', mode: 0o120777 },
  ])
  const dest = join(root, 'yt-dlp', '2026.12.12')
  expect(await extractZip(zip, dest)).toBe(3)
  expect(readFileSync(join(dest, '_internal/lib.txt'), 'utf8')).toBe('library')
  expect(readFileSync(join(dest, 'stored.bin'), 'utf8')).toBe('raw')
  if (process.platform !== 'win32') {
    expect(statSync(join(dest, 'yt-dlp_macos')).mode & 0o111).not.toBe(0)
    expect(statSync(join(dest, '_internal/lib.txt')).mode & 0o111).toBe(0)
    expect(lstatSync(join(dest, '_internal/Current')).isSymbolicLink()).toBe(true)
    expect(readlinkSync(join(dest, '_internal/Current'))).toBe('lib.txt')
  }
  // 临时目录已经改名，不留下 .tmp
  expect(existsSync(`${dest}.tmp`)).toBe(false)
})

test('extractZip replaces an existing destination', async () => {
  const dest = join(root, 'v1')
  await extractZip(makeZip([{ name: 'a.txt', data: 'one' }]), dest)
  await extractZip(makeZip([{ name: 'b.txt', data: 'two' }]), dest)
  expect(existsSync(join(dest, 'a.txt'))).toBe(false)
  expect(readFileSync(join(dest, 'b.txt'), 'utf8')).toBe('two')
})

for (const [label, name] of [
  ['parent directory', '../evil.txt'],
  ['nested parent directory', 'a/../../evil.txt'],
  ['absolute path', '/tmp/evil.txt'],
  ['windows drive', 'C:/evil.txt'],
  ['backslash separator', 'a\\..\\..\\evil.txt'],
] as const) {
  test(`extractZip rejects entries escaping the destination: ${label}`, async () => {
    const dest = join(root, 'out')
    await expect(extractZip(makeZip([{ name: 'ok.txt', data: 'ok' }, { name, data: 'x' }]), dest)).rejects.toThrow(/zip:/)
    // 整体失败：目标目录和临时目录都不存在，上级目录里也没有写出文件
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.tmp`)).toBe(false)
    expect(existsSync(join(root, 'evil.txt'))).toBe(false)
  })
}

test('extractZip rejects symlinks pointing outside the destination', async () => {
  const dest = join(root, 'out')
  const outside = makeZip([{ name: 'link', data: '../../etc/passwd', mode: 0o120777 }])
  await expect(extractZip(outside, dest)).rejects.toThrow(/symlink/)
  const absolute = makeZip([{ name: 'link', data: '/etc/passwd', mode: 0o120777 }])
  await expect(extractZip(absolute, dest)).rejects.toThrow(/symlink/)
  expect(existsSync(dest)).toBe(false)
})

test('extractZip rejects corrupted data', async () => {
  const zip = makeZip([{ name: 'a.txt', data: 'hello world', store: true }])
  // 改掉内容里的一个字节，CRC 对不上
  const i = zip.indexOf('hello world')
  zip[i] = 'j'.charCodeAt(0)
  await expect(extractZip(zip, join(root, 'out'))).rejects.toThrow(/checksum/)
})

test('unzipFile still extracts a single entry (patch updates)', async () => {
  const zip = makeZip([{ name: 'other', data: 'x' }, { name: 'update.asar', data: 'asar-bytes' }])
  expect((await unzipFile(zip, 'update.asar')).toString()).toBe('asar-bytes')
  await expect(unzipFile(zip, 'missing')).rejects.toThrow(/not found/)
})

test('extractEntries streams the wanted entries of a zip file to the given paths', async () => {
  const big = Buffer.alloc(3 * 1024 * 1024, 7)
  const zipFile = join(root, 'pkg.zip')
  writeFileSync(
    zipFile,
    makeZip([
      { name: 'pkg/', mode: 0o040755 },
      { name: 'pkg/bin/ffplay.exe', data: 'not wanted' },
      { name: 'pkg/bin/ffmpeg.exe', data: big, mode: 0o100755 },
      { name: 'pkg/bin/ffprobe.exe', data: 'probe', store: true },
      { name: 'pkg/LICENSE.txt', data: '' },
    ]),
  )
  const out = join(root, 'stage')
  await extractEntries(zipFile, {
    'pkg/bin/ffmpeg.exe': join(out, 'ffmpeg.exe'),
    'pkg/bin/ffprobe.exe': join(out, 'ffprobe.exe'),
    'pkg/LICENSE.txt': join(out, 'LICENSE.txt'),
  })
  expect(readFileSync(join(out, 'ffmpeg.exe')).equals(big)).toBe(true)
  expect(readFileSync(join(out, 'ffprobe.exe'), 'utf8')).toBe('probe')
  expect(readFileSync(join(out, 'LICENSE.txt'), 'utf8')).toBe('')
  expect(existsSync(join(out, 'ffplay.exe'))).toBe(false)
  if (process.platform !== 'win32') expect(statSync(join(out, 'ffmpeg.exe')).mode & 0o111).not.toBe(0)
})

test('extractEntries fails on a missing entry or corrupted data', async () => {
  const zipFile = join(root, 'pkg.zip')
  writeFileSync(zipFile, makeZip([{ name: 'ffmpeg', data: 'hello world', store: true }]))
  await expect(extractEntries(zipFile, { ffprobe: join(root, 'ffprobe') })).rejects.toThrow(/not found/)
  const zip = readFileSync(zipFile)
  zip[zip.indexOf('hello world')] = 'j'.charCodeAt(0)
  writeFileSync(zipFile, zip)
  await expect(extractEntries(zipFile, { ffmpeg: join(root, 'ffmpeg') })).rejects.toThrow(/checksum/)
})

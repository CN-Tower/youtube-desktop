import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { readAsarFile, unzipFile } from '../../src/main/update/archive'
import { isJustUpdated, matchPatch, parsePatches, patchBucket, pickPatch, type PatchContext, type PatchInfo } from '../../src/main/update/rules'

const ctx: PatchContext = { base: '0.1.0', running: '0.1.0', platform: 'darwin', deviceId: 'device-a', failed: '' }

function patch(over: Partial<Record<keyof PatchInfo, unknown>> = {}): PatchInfo {
  return parsePatches({ patchs: [{ on: true, v: '0.1.1', b: '0~999', um: 'https://x/update.zip', ...over }] })[0]
}

test('parsePatches: normalizes fields and rejects bad shapes', () => {
  expect(() => parsePatches({})).toThrow()
  expect(() => parsePatches(null)).toThrow()
  const [p] = parsePatches({ patchs: [{ on: 1, v: 'v0.1.1', bc: -3, b: 5, ul: ' https://l ' }, 'junk'] })
  expect(p).toMatchObject({ on: false, v: '0.1.1', bc: 1000, b: '', ul: 'https://l', uw: '' })
  expect(parsePatches({ patchs: [{ v: 'abc' }] })[0].v).toBe('')
})

test('matchPatch: switch, platform url, base version and failed version', () => {
  expect(matchPatch(patch(), ctx)).toBe(true)
  expect(matchPatch(patch({ on: false }), ctx)).toBe(false)
  expect(matchPatch(patch(), { ...ctx, platform: 'win32' })).toBe(false)
  expect(matchPatch(patch({ ul: 'https://l' }), { ...ctx, platform: 'linux' })).toBe(true)
  expect(matchPatch(patch({ v: '0.1.0' }), ctx)).toBe(false)
  expect(matchPatch(patch(), { ...ctx, failed: '0.1.1' })).toBe(false)
})

test('matchPatch: sv / ev compare the running version, invalid range never matches', () => {
  expect(matchPatch(patch({ sv: '0.1.0', ev: '0.1.0' }), ctx)).toBe(true)
  expect(matchPatch(patch({ sv: '0.1.1' }), ctx)).toBe(false)
  expect(matchPatch(patch({ v: '0.1.2', ev: '0.1.0' }), { ...ctx, running: '0.1.1' })).toBe(false)
  expect(matchPatch(patch({ sv: 'bad' }), ctx)).toBe(false)
})

test('matchPatch: buckets, whitelist and blacklist', () => {
  const bucket = patchBucket(ctx.deviceId, '', 1000)
  expect(matchPatch(patch({ b: `${bucket}` }), ctx)).toBe(true)
  expect(matchPatch(patch({ b: `${bucket}~${bucket}` }), ctx)).toBe(true)
  expect(matchPatch(patch({ b: `${(bucket + 1) % 1000}` }), ctx)).toBe(false)
  // 空的 b 只有白名单能命中
  expect(matchPatch(patch({ b: '' }), ctx)).toBe(false)
  expect(matchPatch(patch({ b: '', wl: 'x, device-a' }), ctx)).toBe(true)
  expect(matchPatch(patch({ wl: 'device-a', bl: 'device-a' }), ctx)).toBe(false)
  // 盐值和桶总数参与计算
  expect(patchBucket('device-a', 'salt', 1000)).not.toBe(patchBucket('device-a', '', 1000))
  expect(patchBucket('device-a', '', 10)).toBeLessThan(10)
})

test('pickPatch: highest matched version, including the running one', () => {
  const list = parsePatches({
    patchs: [
      { on: true, v: '0.1.1', b: '0~999', um: 'u' },
      { on: true, v: '0.1.3', b: '0~999', um: 'u', bl: 'device-a' },
      { on: true, v: '0.1.2', b: '0~999', um: 'u' },
    ],
  })
  expect(pickPatch(list, ctx)?.v).toBe('0.1.2')
  // 已经在运行 0.1.2：仍然选中 0.1.2，不会回到 0.1.1
  expect(pickPatch(list, { ...ctx, running: '0.1.2' })?.v).toBe('0.1.2')
  // 0.1.2 关掉后回滚到 0.1.1
  list[2].on = false
  expect(pickPatch(list, { ...ctx, running: '0.1.2' })?.v).toBe('0.1.1')
  expect(pickPatch([], ctx)).toBeNull()
})

/** 和 scripts/after-build.js 相同结构的单文件 zip（中央目录写在后面，带一个 extra 字段测试偏移） */
function zip(name: string, data: Buffer, method: 0 | 8 = 8) {
  const body = method === 8 ? deflateRawSync(data) : data
  const nameBuf = Buffer.from(name)
  const extra = Buffer.from([0xfe, 0xca, 0, 0])
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(method, 8)
  local.writeUInt32LE(crc32(data), 14)
  local.writeUInt32LE(body.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(extra.length, 28)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(method, 10)
  central.writeUInt32LE(crc32(data), 16)
  central.writeUInt32LE(body.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + nameBuf.length, 12)
  end.writeUInt32LE(local.length + nameBuf.length + extra.length + body.length, 16)
  return Buffer.concat([local, nameBuf, extra, body, central, nameBuf, end])
}

test('unzipFile: deflate and store, checksum and missing entry', async () => {
  const data = Buffer.from('hello asar '.repeat(100))
  expect((await unzipFile(zip('update.asar', data), 'update.asar')).equals(data)).toBe(true)
  expect((await unzipFile(zip('update.asar', data, 0), 'update.asar')).equals(data)).toBe(true)
  await expect(unzipFile(zip('other.asar', data), 'update.asar')).rejects.toThrow('not found')
  const broken = zip('update.asar', data, 0)
  broken[30 + 'update.asar'.length + 4 + 5] ^= 0xff
  await expect(unzipFile(broken, 'update.asar')).rejects.toThrow('checksum')
  await expect(unzipFile(Buffer.from('not a zip'), 'update.asar')).rejects.toThrow()
})

/** 按 @electron/asar 的格式拼一个 asar */
function asar(files: Record<string, string>) {
  const tree: Record<string, unknown> = { files: {} }
  const bodies: Buffer[] = []
  let offset = 0
  for (const [path, text] of Object.entries(files)) {
    const segs = path.split('/')
    let node = tree as { files: Record<string, unknown> }
    for (const seg of segs.slice(0, -1)) node = (node.files[seg] ??= { files: {} }) as typeof node
    const body = Buffer.from(text)
    node.files[segs.at(-1)!] = { size: body.length, offset: String(offset) }
    bodies.push(body)
    offset += body.length
  }
  const json = Buffer.from(JSON.stringify(tree))
  const padded = Math.ceil(json.length / 4) * 4
  const header = Buffer.alloc(8 + padded)
  header.writeUInt32LE(4 + padded, 0)
  header.writeUInt32LE(json.length, 4)
  json.copy(header, 8)
  const size = Buffer.alloc(8)
  size.writeUInt32LE(4, 0)
  size.writeUInt32LE(header.length, 4)
  return Buffer.concat([size, header, ...bodies])
}

test('readAsarFile: nested files, missing files and bad header', () => {
  const a = asar({ 'package.json': '{"version":"0.1.1"}', 'app/main/index.js': 'console.log(1)' })
  expect(JSON.parse(readAsarFile(a, 'package.json').toString()).version).toBe('0.1.1')
  expect(readAsarFile(a, 'app/main/index.js').toString()).toBe('console.log(1)')
  expect(() => readAsarFile(a, 'app/main/missing.js')).toThrow('not found')
  expect(() => readAsarFile(a, 'app')).toThrow('not found')
  expect(() => readAsarFile(Buffer.from('garbage-garbage-garbage'), 'package.json')).toThrow()
})

test('readAsarFile + unzipFile: real dist/update-<platform>-v<version>.zip when present', async () => {
  let names: string[] = []
  try {
    names = readdirSync('dist').filter((n) => /^update-(mac|win|linux)-v.+\.zip$/.test(n))
  } catch {
    // dist 不存在
  }
  if (!names.length) {
    test.skip(true, 'dist/update-*.zip not built')
    return
  }
  for (const name of names) {
    const a = await unzipFile(readFileSync(`dist/${name}`), 'update.asar')
    const pkg = JSON.parse(readAsarFile(a, 'package.json').toString())
    // 文件名里的版本和增量包里 package.json 的版本一致（客户端下载后按 update.json 的 v 校验后者）
    expect(name).toBe(`update-${name.split('-')[1]}-v${pkg.version}.zip`)
  }
})

test('isJustUpdated: only the first run of a higher patch version', () => {
  // 运行安装包：全量安装、重新安装都不提示
  expect(isJustUpdated('0.1.0', '0.1.0', undefined)).toBe(false)
  expect(isJustUpdated('0.2.0', '0.2.0', '0.1.3')).toBe(false)
  // 运行增量包，从旧版本更新过来
  expect(isJustUpdated('0.1.2', '0.1.0', '0.1.0')).toBe(true)
  expect(isJustUpdated('0.1.2', '0.1.0', '0.1.1')).toBe(true)
  // 旧版本不写记录：带这段代码的增量包第一次运行
  expect(isJustUpdated('0.1.2', '0.1.0', undefined)).toBe(true)
  expect(isJustUpdated('0.1.2', '0.1.0', 'junk')).toBe(true)
  // 同一版本再次启动、回滚到较低版本
  expect(isJustUpdated('0.1.2', '0.1.0', '0.1.2')).toBe(false)
  expect(isJustUpdated('0.1.1', '0.1.0', '0.1.2')).toBe(false)
  expect(isJustUpdated('junk', '0.1.0', '0.1.0')).toBe(false)
})

test('afterPack: generates app.hash beside app.asar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ytdc-app-hash-'))
  try {
    const asar = Buffer.from('test app.asar')
    writeFileSync(join(dir, 'app.asar'), asar)
    const { afterPack } = await import(new URL('../../scripts/after-build.js', import.meta.url).href)
    await afterPack({ appOutDir: dir, packager: { getResourcesDir: () => dir } })
    expect(readFileSync(join(dir, 'app.hash'), 'utf8')).toBe(`${createHash('sha256').update(asar).digest('hex')}\n`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

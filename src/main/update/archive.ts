import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, mkdir, open, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { PassThrough, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { crc32, createInflateRaw, inflateRaw } from 'node:zlib'

/**
 * 增量包和下载组件用到的两个文件格式，只实现用得到的部分：
 * - zip：scripts/after-build.js 生成的 update-<平台>-v<版本>.zip（里面只有 update.asar）；下载组件的 yt-dlp onedir 包和
 *   FFmpeg 包（extractZip，specs/2026-12-17-download-videos.md 6.5）。支持 store、deflate，不支持 ZIP64 和加密
 * - asar：读出 package.json、确认主进程入口存在，下载后先校验再落盘
 */

const inflateRawAsync = promisify(inflateRaw)

const EOCD_SIG = 0x06054b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50

function findEocd(zip: Buffer) {
  // 中央目录结束记录 22 字节，后面最多跟 65535 字节的注释
  const min = Math.max(0, zip.length - 22 - 0xffff)
  for (let i = zip.length - 22; i >= min; i--) {
    if (zip.readUInt32LE(i) === EOCD_SIG) return i
  }
  throw new Error('zip: end of central directory not found')
}

interface CentralEntry {
  name: string
  flags: number
  method: number
  crc: number
  compressedSize: number
  size: number
  localOffset: number
  /** 创建系统（高字节，3 为 Unix） */
  madeBy: number
  /** 外部属性：Unix 系统下高 16 位是 st_mode */
  externalAttrs: number
}

/** 读中央目录：每个条目的名称、压缩方式、大小和外部属性 */
function readCentral(zip: Buffer): CentralEntry[] {
  const eocd = findEocd(zip)
  const count = zip.readUInt16LE(eocd + 10)
  const p = zip.readUInt32LE(eocd + 16)
  if (count === 0xffff || p === 0xffffffff) throw new Error('zip: ZIP64 not supported')
  return parseCentral(zip, p, count)
}

/** 从 buf 的 start 处解析 count 个中央目录条目 */
function parseCentral(zip: Buffer, start: number, count: number): CentralEntry[] {
  let p = start
  const out: CentralEntry[] = []
  for (let i = 0; i < count; i++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== CENTRAL_SIG) throw new Error('zip: bad central directory')
    const nameLen = zip.readUInt16LE(p + 28)
    const extraLen = zip.readUInt16LE(p + 30)
    const commentLen = zip.readUInt16LE(p + 32)
    out.push({
      madeBy: zip.readUInt16LE(p + 4) >> 8,
      flags: zip.readUInt16LE(p + 8),
      method: zip.readUInt16LE(p + 10),
      crc: zip.readUInt32LE(p + 16),
      compressedSize: zip.readUInt32LE(p + 20),
      size: zip.readUInt32LE(p + 24),
      externalAttrs: zip.readUInt32LE(p + 38),
      localOffset: zip.readUInt32LE(p + 42),
      name: zip.toString('utf8', p + 46, p + 46 + nameLen),
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

/** 读出一个条目的内容，校验大小和 CRC32 */
async function readEntry(zip: Buffer, e: CentralEntry): Promise<Buffer> {
  if (e.flags & 1) throw new Error('zip: encrypted entry')
  if ([e.compressedSize, e.size, e.localOffset].includes(0xffffffff)) throw new Error('zip: ZIP64 not supported')
  if (e.localOffset + 30 > zip.length || zip.readUInt32LE(e.localOffset) !== LOCAL_SIG) throw new Error('zip: bad local header')
  // 本地文件头的 extra 长度可能和中央目录里的不同，数据起点按本地文件头算
  const start = e.localOffset + 30 + zip.readUInt16LE(e.localOffset + 26) + zip.readUInt16LE(e.localOffset + 28)
  const raw = zip.subarray(start, start + e.compressedSize)
  if (raw.length !== e.compressedSize) throw new Error('zip: truncated')
  let data: Buffer
  if (e.method === 0) data = raw
  else if (e.method === 8) data = await inflateRawAsync(raw, { maxOutputLength: Math.max(e.size, 1) })
  else throw new Error(`zip: unsupported method ${e.method}`)
  if (data.length !== e.size || crc32(data) !== e.crc) throw new Error('zip: checksum mismatch')
  return data
}

/**
 * 从 zip 文件里流式取出几个文件到指定位置（下载组件，specs/2026-12-17-download-videos.md 6.5）：只读中央目录和要取的条目，
 * 不把整个 zip 读进内存（Windows 的 FFmpeg 整包约 206 MB，ffmpeg.exe 解压后约 173 MB）。逐个校验大小和 CRC32。
 * wanted 是 zip 内路径 → 输出文件，输出路径由调用方决定，不使用 zip 里的路径。可执行位按 mode 设置
 */
export async function extractEntries(zipFile: string, wanted: Record<string, string>, mode = 0o755): Promise<void> {
  const fh = await open(zipFile, 'r')
  let entries: CentralEntry[]
  try {
    const { size } = await fh.stat()
    const tailLen = Math.min(size, 22 + 0xffff)
    const tail = Buffer.alloc(tailLen)
    await fh.read(tail, 0, tailLen, size - tailLen)
    const eocd = findEocd(tail)
    const count = tail.readUInt16LE(eocd + 10)
    const cdSize = tail.readUInt32LE(eocd + 12)
    const cdOffset = tail.readUInt32LE(eocd + 16)
    if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) throw new Error('zip: ZIP64 not supported')
    if (cdOffset + cdSize > size) throw new Error('zip: bad central directory')
    const cd = Buffer.alloc(cdSize)
    await fh.read(cd, 0, cdSize, cdOffset)
    entries = parseCentral(cd, 0, count)
    for (const [name, dest] of Object.entries(wanted)) {
      const e = entries.find((x) => x.name === name)
      if (!e) throw new Error(`zip: ${name} not found`)
      if (e.flags & 1) throw new Error('zip: encrypted entry')
      if ([e.compressedSize, e.size, e.localOffset].includes(0xffffffff)) throw new Error('zip: ZIP64 not supported')
      if (e.method !== 0 && e.method !== 8) throw new Error(`zip: unsupported method ${e.method}`)
      const local = Buffer.alloc(30)
      await fh.read(local, 0, 30, e.localOffset)
      if (local.readUInt32LE(0) !== LOCAL_SIG) throw new Error('zip: bad local header')
      // 本地文件头的 extra 长度可能和中央目录里的不同，数据起点按本地文件头算
      const start = e.localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
      if (start + e.compressedSize > size) throw new Error('zip: truncated')
      await mkdir(dirname(dest), { recursive: true })
      let crc = 0
      let n = 0
      const check = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          crc = crc32(chunk, crc)
          n += chunk.length
          cb(null, chunk)
        },
      })
      const source = e.compressedSize ? createReadStream(zipFile, { start, end: start + e.compressedSize - 1 }) : PassThrough.from([])
      await pipeline(source, e.method === 8 ? createInflateRaw() : new PassThrough(), check, createWriteStream(dest, { mode }))
      if (n !== e.size || crc !== e.crc) throw new Error(`zip: checksum mismatch (${name})`)
      if (process.platform !== 'win32') await chmod(dest, mode)
    }
  } finally {
    await fh.close()
  }
}

/** 从 zip 里取出一个文件，校验大小和 CRC32 */
export async function unzipFile(zip: Buffer, name: string): Promise<Buffer> {
  const entry = readCentral(zip).find((e) => e.name === name)
  if (!entry) throw new Error(`zip: ${name} not found`)
  return readEntry(zip, entry)
}

const S_IFMT = 0o170000
const S_IFLNK = 0o120000
const S_IFDIR = 0o040000

/** 解析结果在 root 之内（root 本身不算） */
function inside(root: string, target: string) {
  const rel = relative(root, target)
  return !!rel && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)
}

/**
 * 把整个 zip 解压到 destDir（download 6.5）：
 * - 按中央目录的外部属性恢复 Unix 权限位（可执行位）；S_IFLNK 的条目按符号链接创建，链接目标也要在 destDir 之内；
 * - 每个条目的路径先 resolve 到 destDir 下，不在 destDir 内（../、绝对路径、Windows 盘符、反斜杠）就整体失败；
 * - 先解压到 `<destDir>.tmp`，全部成功后再改名为 destDir，失败时删掉临时目录，不留半个目录。
 * destDir 已存在时先删除。返回解压出的文件数。
 */
export async function extractZip(zip: Buffer, destDir: string): Promise<number> {
  const entries = readCentral(zip)
  const final = resolve(destDir)
  const tmp = `${final}.tmp`
  await rm(tmp, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  const links: { path: string; target: string }[] = []
  let files = 0
  try {
    for (const e of entries) {
      const name = e.name
      // 反斜杠和盘符在 Windows 上是路径分隔符 / 绝对路径，一律拒绝；条目名本身也不能是绝对路径
      if (!name || name.includes('\\') || /^[A-Za-z]:/.test(name) || name.startsWith('/') || name.includes('\0')) {
        throw new Error(`zip: unsafe entry name ${JSON.stringify(name.slice(0, 80))}`)
      }
      const target = resolve(tmp, name)
      if (!inside(tmp, target)) throw new Error(`zip: entry escapes destination ${JSON.stringify(name.slice(0, 80))}`)
      const unix = e.madeBy === 3
      const mode = unix ? (e.externalAttrs >>> 16) & 0xffff : 0
      const type = mode & S_IFMT
      if (name.endsWith('/') || type === S_IFDIR) {
        await mkdir(target, { recursive: true })
        continue
      }
      const data = await readEntry(zip, e)
      await mkdir(dirname(target), { recursive: true })
      if (type === S_IFLNK) {
        const linkTarget = data.toString('utf8')
        if (!linkTarget || isAbsolute(linkTarget) || linkTarget.includes('\\') || /^[A-Za-z]:/.test(linkTarget)) {
          throw new Error(`zip: unsafe symlink ${JSON.stringify(name.slice(0, 80))}`)
        }
        // 链接目标按链接所在目录解析，结果也要在解压目录之内
        if (!inside(tmp, resolve(dirname(target), linkTarget))) throw new Error(`zip: symlink escapes destination ${JSON.stringify(name.slice(0, 80))}`)
        links.push({ path: target, target: linkTarget })
        continue
      }
      await writeFile(target, data, { flag: 'wx' })
      const perm = mode & 0o777
      if (process.platform !== 'win32' && perm) await chmod(target, perm & 0o755)
      files++
    }
    // 符号链接最后创建：先写文件，再建链接，后面的条目不能通过链接写到别处
    for (const l of links) await symlink(l.target, l.path)
    await rm(final, { recursive: true, force: true })
    await rename(tmp, final)
    return files
  } catch (e) {
    await rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

interface AsarNode {
  files?: Record<string, AsarNode>
  offset?: string
  size?: number
  unpacked?: boolean
  link?: string
}

/**
 * 读取 asar 里的一个文件。格式见 @electron/asar：
 * 头 8 字节是 pickle（4、文件表 pickle 的长度），接着是文件表 pickle（总长、JSON 长度、JSON），之后是文件内容，
 * 文件表里的 offset 从文件内容开头算。
 */
export function readAsarFile(asar: Buffer, path: string): Buffer {
  if (asar.length < 16 || asar.readUInt32LE(0) !== 4) throw new Error('asar: bad header')
  const headerSize = asar.readUInt32LE(4)
  const jsonSize = asar.readUInt32LE(12)
  if (16 + jsonSize > 8 + headerSize || 8 + headerSize > asar.length) throw new Error('asar: bad header')
  const header = JSON.parse(asar.toString('utf8', 16, 16 + jsonSize)) as AsarNode
  let node: AsarNode | undefined = header
  for (const seg of path.split('/')) node = node?.files?.[seg]
  if (!node || node.files || node.unpacked || node.link || node.offset === undefined || typeof node.size !== 'number') {
    throw new Error(`asar: ${path} not found`)
  }
  const start = 8 + headerSize + Number(node.offset)
  const data = asar.subarray(start, start + node.size)
  if (data.length !== node.size) throw new Error(`asar: ${path} truncated`)
  return data
}

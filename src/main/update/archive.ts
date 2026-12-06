import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'

/**
 * 增量包用到的两个文件格式，只实现用得到的部分：
 * - zip：scripts/after-build.js 生成的 update-<平台>-v<版本>.zip（里面只有 update.asar）。支持 store、deflate，不支持 ZIP64 和加密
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

/** 从 zip 里取出一个文件，校验大小和 CRC32 */
export async function unzipFile(zip: Buffer, name: string): Promise<Buffer> {
  const eocd = findEocd(zip)
  const count = zip.readUInt16LE(eocd + 10)
  let p = zip.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== CENTRAL_SIG) throw new Error('zip: bad central directory')
    const flags = zip.readUInt16LE(p + 8)
    const method = zip.readUInt16LE(p + 10)
    const crc = zip.readUInt32LE(p + 16)
    const compressedSize = zip.readUInt32LE(p + 20)
    const size = zip.readUInt32LE(p + 24)
    const nameLen = zip.readUInt16LE(p + 28)
    const extraLen = zip.readUInt16LE(p + 30)
    const commentLen = zip.readUInt16LE(p + 32)
    const localOffset = zip.readUInt32LE(p + 42)
    const entryName = zip.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (entryName !== name) continue

    if (flags & 1) throw new Error('zip: encrypted entry')
    if ([compressedSize, size, localOffset].includes(0xffffffff)) throw new Error('zip: ZIP64 not supported')
    if (zip.readUInt32LE(localOffset) !== LOCAL_SIG) throw new Error('zip: bad local header')
    // 本地文件头的 extra 长度可能和中央目录里的不同，数据起点按本地文件头算
    const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28)
    const raw = zip.subarray(start, start + compressedSize)
    if (raw.length !== compressedSize) throw new Error('zip: truncated')
    let data: Buffer
    if (method === 0) data = raw
    else if (method === 8) data = await inflateRawAsync(raw, { maxOutputLength: Math.max(size, 1) })
    else throw new Error(`zip: unsupported method ${method}`)
    if (data.length !== size || crc32(data) !== crc) throw new Error('zip: checksum mismatch')
    return data
  }
  throw new Error(`zip: ${name} not found`)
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

// electron-builder 的 afterAllArtifactBuild 钩子：安装包全部打完后，为这次构建的每个平台用 app.asar 生成
// dist/update-<平台>-v<版本>.zip（平台为 mac / win / linux），例如 update-mac-v0.1.0.zip。
// zip 里只有一个文件 update.asar（即 app.asar 改名），供增量更新下载（docs/updater-patch.md）。
// 只打包一个文件，直接用 node:zlib 写 zip，不引入 archiver 等依赖（与 make-icons.mjs 手写 PNG 相同）。
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

/**
 * 在 dist 下某个平台的解包目录里找 app.asar。目录名以 electron-builder 的平台名开头：
 * mac、mac-arm64（*.app/Contents/Resources），win-unpacked、win-arm64-unpacked、linux-unpacked（resources）
 */
function findAppAsars(outDir, platform) {
  const found = []
  for (const dir of readdirSync(outDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    if (dir.name !== platform && !dir.name.startsWith(`${platform}-`)) continue
    const base = join(outDir, dir.name)
    const candidates = [join(base, 'resources/app.asar')]
    for (const name of readdirSync(base)) {
      if (name.endsWith('.app')) candidates.push(join(base, name, 'Contents/Resources/app.asar'))
    }
    found.push(...candidates.filter((p) => existsSync(p)))
  }
  return found
}

/** 只含一个文件的 zip（deflate）。不支持 ZIP64，超过 4GB 时报错 */
function zipSingleFile(name, data, mtime) {
  const compressed = deflateRawSync(data, { level: 9 })
  if (data.length > 0xffffffff || compressed.length > 0xffffffff) {
    throw new Error(`${name} 超过 4GB，需要 ZIP64`)
  }
  const nameBuf = Buffer.from(name)
  const crc = crc32(data)
  // MS-DOS 格式的修改时间（本地时间，秒精度为 2s）
  const time = (mtime.getHours() << 11) | (mtime.getMinutes() << 5) | (mtime.getSeconds() >> 1)
  const date = ((mtime.getFullYear() - 1980) << 9) | ((mtime.getMonth() + 1) << 5) | mtime.getDate()

  // 本地文件头；Buffer.alloc 填 0，没写的字段（标志位、extra 长度等）都是 0
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4) // 解压所需版本 2.0
  local.writeUInt16LE(8, 8) // deflate
  local.writeUInt16LE(time, 10)
  local.writeUInt16LE(date, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)

  // 中央目录
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE((3 << 8) | 20, 4) // 创建系统 Unix，版本 2.0
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(8, 10)
  central.writeUInt16LE(time, 12)
  central.writeUInt16LE(date, 14)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38) // 普通文件，权限 644
  // 本地文件头偏移为 0（第 42 字节）

  // 中央目录结束记录
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8) // 本磁盘条目数
  end.writeUInt16LE(1, 10) // 总条目数
  end.writeUInt32LE(central.length + nameBuf.length, 12)
  end.writeUInt32LE(local.length + nameBuf.length + compressed.length, 16)

  return Buffer.concat([local, nameBuf, compressed, central, nameBuf, end])
}

/** 打进 app.asar 的版本：package.json 的 version，命令行 -c.extraMetadata.version 可以覆盖 */
function appVersion(configuration) {
  const override = configuration?.extraMetadata?.version
  if (typeof override === 'string' && override) return override
  return JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version
}

/**
 * electron-builder 的 afterPack 钩子：在 app.asar 同目录写 app.hash（sha256）。
 * 入口 src/index.ts 用它的内容识别安装包的 app.asar 是否被覆盖安装，不再依赖可能被软件管家改动的 ctime。
 * 必须在 afterPack 写：afterAllArtifactBuild 时安装包已经打完，再写就进不了安装包了。
 */
export async function afterPack({ appOutDir, packager }) {
  const resources = packager.getResourcesDir(appOutDir)
  const asar = join(resources, 'app.asar')
  if (!existsSync(asar)) throw new Error(`没有找到 ${asar}`)
  const hash = createHash('sha256').update(readFileSync(asar)).digest('hex')
  const file = join(resources, 'app.hash')
  writeFileSync(file, `${hash}\n`)
  console.log(`  • created app.hash  file=${file}`)
}

export default async function afterAllArtifactBuild({ outDir, platformToTargets, configuration }) {
  const dir = resolve(outDir)
  const version = appVersion(configuration)
  // buildConfigurationKey 是 electron-builder 的平台名：mac / win / linux
  const platforms = [...platformToTargets.keys()].map((p) => p.buildConfigurationKey)
  if (!platforms.length) throw new Error('这次构建没有平台')

  for (const platform of platforms) {
    const asars = findAppAsars(dir, platform)
    if (!asars.length) throw new Error(`没有在 ${dir} 找到 ${platform} 的 app.asar`)
    // dist 里可能留着之前打的其它架构，取最新的一个。
    // 依赖都是纯 JS（没有 .node 原生模块），同一次构建里 arm64、x64 的 app.asar 内容相同，取哪个都一样。
    const [source] = asars.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    const name = `update-${platform}-v${version}.zip`
    const file = join(dir, name)
    writeFileSync(file, zipSingleFile('update.asar', readFileSync(source), statSync(source).mtime))
    console.log(`  • created ${name}  file=${file} from=${source}`)
  }
}

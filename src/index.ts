// 主进程入口（package.json 的 main 指向它生成的 app/index.js）：决定运行安装包里的主进程 app/main/index.js，
// 还是增量更新下载的 userData/Resource/app-<版本>.asar（下载逻辑见 src/main/update，docs/updater-patch.md）。
//
// 构建时只去掉类型、原样生成 app/index.js（electron.vite.config.ts 的 appEntry），不打包：
// 依赖（electron、original-fs、semver）在运行时加载，下面的相对路径也是相对 app/index.js 的。
// 增量包里也有一份 app/index.js，但不会执行，所以这里的逻辑只能随安装包更新。
//
// userData/Resource 下的文件（和 src/main/update/index.ts 约定一致）：
// - version          下次启动要运行的增量版本，下载完成后写入
// - app-<版本>.asar   增量包，即新版本的 app.asar
// - .install         安装包标识：安装包版本 + app.asar 的 SHA-256（安装包 resources/app.hash，缺失时现算）。
//                    重新安装、升级或降级安装后对不上，回到安装包的代码
// - .failed          加载失败的增量版本，下载逻辑不再下载它
//
// 增量包是 .asar 文件，Electron 打过补丁的 fs 会把它当成目录，这里的文件操作都用 original-fs。
//
// 这里不能引入会在加载时注册全局状态的依赖：增量包带着自己的 node_modules，同一个包会再加载一份。
// 例如 electron-log 加载时注册 IPC 处理函数，第二份会报 "Attempted to register a second handler"。
// 也不能引用 src 下的其它模块：这个文件不打包，生成的 app/index.js 里没有它们。
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'original-fs'
import semver from 'semver'

/** 安装包里的主进程入口，相对生成的 app/index.js */
const BASE_ENTRY = './main/index.js'
/** 增量包里的主进程入口 */
const PATCH_ENTRY = 'app/main/index.js'

type Level = 'info' | 'error'

/**
 * app.setVersion 是 Electron 未公开的接口：运行时存在（Electron 45.6.1 实测），但不在 electron.d.ts 里。
 * 升级 Electron 后要确认它还在，否则增量包运行时 app.getVersion() 仍是安装包版本。
 */
const setAppVersion = (version: string) => (app as typeof app & { setVersion(version: string): void }).setVersion(version)

interface Patch {
  version: string
  asar: string
  versionFile: string
}

/** 按 electron-log 的格式追加到 src/main/log.ts 的日志文件 userData/logs/main.log */
function log(level: Level, ...parts: unknown[]) {
  try {
    const d = new Date()
    const p = (n: number, w = 2) => String(n).padStart(w, '0')
    const time = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
    const text = parts.map((x) => (x instanceof Error ? x.stack || x.message : String(x))).join(' ')
    const file = join(app.getPath('userData'), 'logs', 'main.log')
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `[${time}] [${level}]${' '.repeat(6 - level.length)}[entry] ${text}\n`)
  } catch {
    // 日志写不了不影响启动
  }
}

function readText(file: string) {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

/**
 * 安装包里 app.asar 的 SHA-256。打包时在它旁边生成 app.hash，这里直接读取，正常启动不需要重新哈希整个归档；
 * app.hash 缺失或不是合法摘要时现算一份（4 MB 约 10 ms）。
 * 不用 ctime 做安装包标识：软件管家或系统只改文件时间也会让 ctime 变化。覆盖安装会同时替换 app.asar
 * 和 app.hash，`.install` 里记录的摘要对不上才说明安装包变了。
 */
function appAsarHash() {
  const cached = readText(join(dirname(app.getAppPath()), 'app.hash')).toLowerCase()
  if (/^[0-9a-f]{64}$/.test(cached)) return cached
  return createHash('sha256').update(readFileSync(app.getAppPath())).digest('hex')
}

/** 要运行的增量包，没有可用的时返回 null */
function findPatch(dir: string, base: string): Patch | null {
  const versionFile = join(dir, 'version')
  const installFile = join(dir, '.install')
  mkdirSync(dir, { recursive: true })
  // 覆盖安装会换掉 app.asar 和 app.hash；软件管家改 ctime 不影响这个标识
  const install = `${base} ${appAsarHash()}`
  if (readText(installFile) !== install) {
    writeFileSync(installFile, install)
    const version = readText(versionFile)
    if (version) {
      log('info', 'app reinstalled, drop patch')
      rmSync(versionFile, { force: true })
      // 版本号合法时把已下载的增量包也删掉，清理逻辑只负责其它残留；非法内容不用来拼路径
      if (semver.valid(version)) {
        rmSync(join(dir, `app-${version}.asar`), { force: true })
        rmSync(join(dir, `app-${version}.asar.download`), { force: true })
      }
    }
    return null
  }
  const version = readText(versionFile)
  if (!version) return null
  const asar = join(dir, `app-${version}.asar`)
  if (!semver.valid(version) || !semver.gt(version, base) || !existsSync(asar)) {
    log('info', `patch v${version} not usable (base v${base}), drop it`)
    rmSync(versionFile, { force: true })
    return null
  }
  return { version, asar, versionFile }
}

async function main() {
  // 开发环境不加载增量包
  if (!app.isPackaged) return import(BASE_ENTRY)

  const dir = join(app.getPath('userData'), 'Resource')
  const base = app.getVersion()
  let patch: Patch | null = null
  try {
    patch = findPatch(dir, base)
  } catch (e) {
    log('error', 'check patch failed:', e)
  }
  if (!patch) return import(BASE_ENTRY)

  // app.getVersion() 默认取安装包 package.json 的版本，改成增量版本（关于页、统计、electron-updater 都用它）
  setAppVersion(patch.version)
  log('info', `run patch v${patch.version} (base v${base})`)
  try {
    await import(pathToFileURL(join(patch.asar, PATCH_ENTRY)).href)
  } catch (e) {
    log('error', `patch v${patch.version} failed to load:`, e)
    try {
      writeFileSync(join(dir, '.failed'), patch.version)
      rmSync(patch.versionFile, { force: true })
    } catch (err) {
      // version 删不掉时重启也还是加载这个增量包，直接运行安装包的代码
      log('error', 'drop failed patch error:', err)
      setAppVersion(base)
      return import(BASE_ENTRY)
    }
    // 增量包的代码可能已经执行了一部分（注册了事件等），重启后运行安装包的代码
    app.relaunch()
    app.exit(0)
  }
}

// Electron 会等入口模块（包括顶层 await）执行完再发出 ready，主进程里 ready 之前的设置（单实例锁、禁用 GPU 等）照常生效
await main()

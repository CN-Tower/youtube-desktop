// 主进程入口（package.json 的 main）：决定运行安装包里的主进程 app/main/index.js，
// 还是增量更新下载的 userData/Resource/app-<版本>.asar（下载逻辑见 src/main/update，docs/updater-patch.md）。
//
// 这个文件不经过构建，原样打进 app.asar。增量包里也有一份，但不会执行，所以这里的逻辑只能随安装包更新。
//
// userData/Resource 下的文件（和 src/main/update/index.ts 约定一致）：
// - version          下次启动要运行的增量版本，下载完成后写入
// - app-<版本>.asar   增量包，即新版本的 app.asar
// - .install         安装包标识：安装包版本 + app.asar 的 ctime。重新安装、升级或降级安装后对不上，回到安装包的代码
// - .failed          加载失败的增量版本，下载逻辑不再下载它
//
// 增量包是 .asar 文件，Electron 打过补丁的 fs 会把它当成目录，这里的文件操作都用 original-fs。
//
// 这里不能引入会在加载时注册全局状态的依赖：增量包带着自己的 node_modules，同一个包会再加载一份。
// 例如 electron-log 加载时注册 IPC 处理函数，第二份会报 "Attempted to register a second handler"。
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'original-fs'
import semver from 'semver'

const BASE_ENTRY = './main/index.js'
/** 增量包里的主进程入口 */
const PATCH_ENTRY = 'app/main/index.js'

/** 按 electron-log 的格式追加到 src/main/log.ts 的日志文件 userData/logs/main.log */
function log(level, ...parts) {
  try {
    const d = new Date()
    const p = (n, w = 2) => String(n).padStart(w, '0')
    const time = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
    const text = parts.map((x) => (x instanceof Error ? x.stack || x.message : String(x))).join(' ')
    const file = join(app.getPath('userData'), 'logs', 'main.log')
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `[${time}] [${level}]${' '.repeat(6 - level.length)}[entry] ${text}\n`)
  } catch {
    // 日志写不了不影响启动
  }
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

/** 要运行的增量包，没有可用的时返回 null */
function findPatch(dir, base) {
  const versionFile = join(dir, 'version')
  const installFile = join(dir, '.install')
  mkdirSync(dir, { recursive: true })
  // 重新安装后 app.asar 是新写入的文件，ctime 会变；安装包版本变了也一样
  const install = `${base} ${statSync(app.getAppPath()).ctimeMs}`
  if (readText(installFile) !== install) {
    writeFileSync(installFile, install)
    if (existsSync(versionFile)) {
      log('info', 'app reinstalled, drop patch')
      rmSync(versionFile, { force: true })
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
  let patch = null
  try {
    patch = findPatch(dir, base)
  } catch (e) {
    log('error', 'check patch failed:', e)
  }
  if (!patch) return import(BASE_ENTRY)

  // app.getVersion() 默认取安装包 package.json 的版本，改成增量版本（关于页、统计、electron-updater 都用它）
  app.setVersion(patch.version)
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
      app.setVersion(base)
      return import(BASE_ENTRY)
    }
    // 增量包的代码可能已经执行了一部分（注册了事件等），重启后运行安装包的代码
    app.relaunch()
    app.exit(0)
  }
}

// Electron 会等入口模块（包括顶层 await）执行完再发出 ready，主进程里 ready 之前的设置（单实例锁、禁用 GPU 等）照常生效
await main()

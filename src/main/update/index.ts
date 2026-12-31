import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, net } from 'electron'
// 增量包是 .asar 文件，Electron 打过补丁的 fs 会把它当成目录；读写、删除它们都用 original-fs
import { existsSync, promises as ofs, readdirSync, readFileSync as readRaw, renameSync, rmSync, writeFileSync } from 'original-fs'
import type { PatchStatus } from '../../shared/ipc'
import { IS_DEV } from '../env'
import { log } from '../log'
import { getStore } from '../store'
import { readAsarFile, unzipFile } from './archive'
import { isJustUpdated, parsePatches, patchUrl, pickPatch, type PatchContext } from './rules'

/**
 * 增量更新（docs/updater-patch.md）：按 update.json 的配置下载新版本的 app.asar，下次启动时由 app/index.js 加载。
 * 只替换应用代码（app.asar），Electron 本身不变；Electron 版本有变化时要发安装包。
 *
 * userData/Resource 下的文件和 app/index.js（源码 src/index.ts）约定一致：
 * - version          下次启动要运行的增量版本
 * - app-<版本>.asar   增量包
 * - .install         app/index.js 写入的安装包标识（安装包版本 + app.asar 的 SHA-256）
 * - .failed          加载失败过的增量版本（app/index.js 写入），不再下载
 *
 * 开发环境默认不检查；YTDC_PATCH_URL 指向一个 update.json 时检查并下载（可以用 http），用来调试下载流程，
 * 开发环境下 app/index.js 不会加载下载的增量包。
 *
 * 增量包下载好之后，主界面 header 的设置按钮带小红点并弹出提示，设置弹窗顶部显示"重启更新"按钮，设置"关于"里显示提示和"立即重启"（patchStatus / patch:status）。
 */

const UPDATE_JSON = 'https://cntower.org.cn/youtube/update.json'
const FIRST_CHECK_DELAY = 10_000
const CHECK_INTERVAL = 60 * 60 * 1000
const FETCH_TIMEOUT = 15_000
const DOWNLOAD_TIMEOUT = 10 * 60_000
/** 增量包 update-<平台>-v<版本>.zip 里的文件名（scripts/after-build.js） */
const ZIP_ENTRY = 'update.asar'
/** 增量包的主进程入口，app/index.js 从这里加载 */
const PATCH_MAIN = 'app/main/index.js'

const updateDir = () => join(app.getPath('userData'), 'Resource')
const versionFile = () => join(updateDir(), 'version')
const asarPath = (v: string) => join(updateDir(), `app-${v}.asar`)

const DEV_URL = IS_DEV ? process.env.YTDC_PATCH_URL : undefined
/** 开发环境只在指定了 YTDC_PATCH_URL 时启用，否则会读到安装版留在同一个 userData 里的增量包 */
const ENABLED = !IS_DEV || !!DEV_URL

let checking = false
/** 本次运行已经下载好的版本 */
let downloaded = ''
let notify: (s: PatchStatus) => void = () => {}
/** 上次推送的已就绪版本，没变化时不重复推送 */
let notified = ''

function readText(file: string) {
  try {
    return readRaw(file, 'utf8').trim()
  } catch {
    return ''
  }
}

/** 先写临时文件再改名，读到的不会是写了一半的内容 */
function writeText(file: string, text: string) {
  writeFileSync(`${file}.tmp`, text)
  renameSync(`${file}.tmp`, file)
}

/** 安装包的版本。运行增量包时 app/index.js 用 app.setVersion 改成了增量版本，这里从安装包的 package.json 读 */
function baseVersion() {
  return (JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { version: string }).version
}

/** 随机生成、保存在本地的设备 ID，只用于分桶和黑白名单，不上报；设置"关于"里显示（app:info） */
export function deviceId() {
  const store = getStore()
  let id = store.get('deviceId')
  if (typeof id !== 'string' || !id) {
    id = randomUUID()
    store.set('deviceId', id)
  }
  return id
}

function context(): PatchContext {
  return {
    base: baseVersion(),
    running: app.getVersion(),
    platform: process.platform,
    deviceId: deviceId(),
    failed: readText(join(updateDir(), '.failed')),
  }
}

/**
 * 已就绪的增量版本：version 指向的不是正在运行的版本，并且增量包在，下次启动 app/index.js 会加载它。
 * 开发环境 app/index.js 不加载增量包，重启后仍是就绪状态。
 */
function readyVersion() {
  if (!ENABLED) return ''
  const v = readText(versionFile())
  return v && v !== app.getVersion() && existsSync(asarPath(v)) ? v : ''
}

/** 增量更新的当前状态（app:patch-status） */
export function patchStatus(): PatchStatus {
  const version = readyVersion()
  return version ? { ready: true, version } : { ready: false }
}

/** 就绪状态有变化时推给主页面 */
function publish() {
  const v = readyVersion()
  if (v === notified) return
  notified = v
  notify(patchStatus())
}

/** 增量包会被执行，只允许 https（开发调试时允许 http） */
function assertSecureUrl(url: string) {
  const { protocol } = new URL(url)
  if (protocol !== 'https:' && !(IS_DEV && protocol === 'http:')) throw new Error(`insecure url (${protocol})`)
}

/** 删掉用不到的增量包和下载残留，只保留正在运行的和下次启动要运行的 */
function cleanup() {
  const keep = new Set([asarPath(app.getVersion()), asarPath(readText(versionFile()))])
  let names: string[]
  try {
    names = readdirSync(updateDir())
  } catch {
    return
  }
  for (const name of names) {
    const file = join(updateDir(), name)
    if (!/^app-.+\.asar(\.download)?$/.test(name) || keep.has(file)) continue
    try {
      rmSync(file, { force: true })
      log.info(`[patch] removed ${name}`)
    } catch (e) {
      log.warn(`[patch] remove ${name} failed:`, (e as Error).message)
    }
  }
}

async function download(version: string, url: string) {
  assertSecureUrl(url)
  log.info(`[patch] download v${version}`)
  const res = await net.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) })
  if (!res.ok) throw new Error(`download HTTP ${res.status}`)
  const asar = await unzipFile(Buffer.from(await res.arrayBuffer()), ZIP_ENTRY)
  // 落盘前先校验：版本号对不上时 app/index.js 设置的版本和实际代码不一致，没有主进程入口时启动不了
  const pkg = JSON.parse(readAsarFile(asar, 'package.json').toString('utf8')) as { version?: unknown }
  if (pkg.version !== version) throw new Error(`version mismatch: update.json ${version}, package.json ${String(pkg.version)}`)
  readAsarFile(asar, PATCH_MAIN)

  const target = asarPath(version)
  const tmp = `${target}.download`
  await ofs.mkdir(updateDir(), { recursive: true })
  await ofs.writeFile(tmp, asar)
  await ofs.rename(tmp, target)
  writeText(versionFile(), version)
  log.info(`[patch] v${version} ready (${asar.length} bytes), applies on next launch`)
}

async function check(url: string) {
  if (checking) return
  checking = true
  try {
    assertSecureUrl(url)
    const res = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const ctx = context()
    const hit = pickPatch(parsePatches(await res.json()), ctx)
    if (!hit) return
    if (hit.v === ctx.running) {
      // 已经在运行这个版本；之前下载过别的版本（例如回滚后又撤回）时，下次启动改回当前版本
      if (readText(versionFile()) !== hit.v) {
        writeText(versionFile(), hit.v)
        log.info(`[patch] keep running v${hit.v}`)
        publish()
      }
      return
    }
    if (hit.v === downloaded || (readText(versionFile()) === hit.v && existsSync(asarPath(hit.v)))) return
    await download(hit.v, patchUrl(hit, ctx.platform))
    downloaded = hit.v
    publish()
  } catch (e) {
    log.warn('[patch] check failed:', (e as Error).message)
  } finally {
    checking = false
  }
}

/** 刚完成增量更新时的新版本号，主页面取走一次后清空（app:patch-applied） */
let appliedNotice = ''

/**
 * 启动时记下正在运行的版本，和上次运行的版本比较，判断是不是刚完成增量更新（isJustUpdated）。
 * 开发环境不记录：开发时可能和安装版共用 userData，写入开发版本号会让安装版下次启动误判为刚更新。
 */
function recordRunningVersion() {
  if (IS_DEV) return
  try {
    const store = getStore()
    const running = app.getVersion()
    const last = store.get('lastVersion')
    if (isJustUpdated(running, baseVersion(), last)) {
      appliedNotice = running
      log.info(`[patch] updated to v${running} (last run v${last ?? 'unknown'})`)
    }
    if (last !== running) store.set('lastVersion', running)
  } catch (e) {
    log.warn('[patch] record running version failed:', (e as Error).message)
  }
}

/**
 * 刚完成增量更新时返回新版本号，只返回一次，主页面据此提示"版本已更新到 vx"；其它情况返回空字符串。
 * 只在 YouTube 页面上取：启动页很快会被 YouTube 页面替换，在启动页取走的话提示看不到。
 */
export function takePatchApplied() {
  const v = appliedNotice
  appliedNotice = ''
  return v
}

/** 启动 10s 后检查一次增量更新，之后每小时一次；增量包就绪状态变化时调用 onStatus */
export function startPatchUpdater(onStatus: (s: PatchStatus) => void) {
  recordRunningVersion()
  if (!ENABLED) return
  notify = onStatus
  const url = DEV_URL || UPDATE_JSON
  try {
    cleanup()
    const ctx = context()
    log.info(`[patch] running v${ctx.running} (base v${ctx.base}), device ${ctx.deviceId}`)
    if (ctx.failed) log.warn(`[patch] v${ctx.failed} failed to load before, skipped`)
    notified = readyVersion()
  } catch (e) {
    log.warn('[patch] init failed:', (e as Error).message)
  }
  setTimeout(() => void check(url), FIRST_CHECK_DELAY)
  setInterval(() => void check(url), CHECK_INTERVAL)
}

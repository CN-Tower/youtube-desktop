import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { IS_MAC } from '../env'

/**
 * yt-dlp 需要的 JS 运行时（specs/2026-12-17-download-videos.md 7.2）：直接用客户端自带的 Electron，以 Node 模式运行
 * （ELECTRON_RUN_AS_NODE）。Electron 45.6.1 内置 Node 24.23.0，满足 yt-dlp 对 Node ≥ 22 的要求。
 *
 * macOS 用 `<App> Helper` 可执行文件：Helper 没有 Dock 图标，子进程不会在 Dock 上多出一个图标（VidBee 的做法）；
 * 开发环境是 `Electron Helper`。找不到 Helper 时退回主可执行文件。
 * Windows、Linux 用 process.execPath；AppImage 运行时挂载在 /tmp/.mount_* 下，客户端运行期间路径有效。
 *
 * 依赖 runAsNode fuse 保持开启（electron-builder.js 没有配置 fuses）。关闭这个 fuse 后下载功能会失效（download 7.2）。
 */
export function jsRuntimePath(): string {
  const exe = process.execPath
  if (!IS_MAC) return exe
  // <App>.app/Contents/MacOS/<Name> → <App>.app/Contents/Frameworks/<Name> Helper.app/Contents/MacOS/<Name> Helper
  const name = basename(exe)
  const contents = dirname(dirname(exe))
  const helper = join(contents, 'Frameworks', `${name} Helper.app`, 'Contents', 'MacOS', `${name} Helper`)
  return existsSync(helper) ? helper : exe
}

const PROXY_VARS = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'])

/**
 * yt-dlp 子进程的环境变量（download 7.2）：
 * - ELECTRON_RUN_AS_NODE=1：yt-dlp 自己是 Python，不受影响，启动 JS 运行时时原样传下去；
 * - 删除 NODE_ 开头的变量：防止用户环境里的配置让 Node 加载额外脚本，或者关掉权限模型；
 * - 删除 HTTP_PROXY 等代理变量：代理只用 --proxy 指定；
 * - PYTHONUTF8、PYTHONIOENCODING：Windows 上中文标题、中文路径的输出不会乱码。
 */
export function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue
    if (/^NODE_/i.test(k)) continue
    if (PROXY_VARS.has(k.toLowerCase())) continue
    // Electron 自己的调试变量不传给子进程
    if (/^ELECTRON_/i.test(k)) continue
    env[k] = v
  }
  env.ELECTRON_RUN_AS_NODE = '1'
  env.PYTHONUTF8 = '1'
  env.PYTHONIOENCODING = 'utf-8'
  return env
}

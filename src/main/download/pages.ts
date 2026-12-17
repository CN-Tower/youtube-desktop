import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LOCAL_PLAYER_PAGE, localPlayerQuery, parseLocalPlayerUrl } from '../../shared/download'
import { allowLocalPage } from '../ipc-router'

/**
 * 下载功能的两个本地页面（specs/download-videos.md 10.1、11.3）。主进程代码打包成 app/main/index.js 一个文件，
 * import.meta.dirname 都是 app/main，resources/ 在它的上两级。
 * - 管理页：主窗口自己的 webContents 加载，主窗口 preload（角色 main）挂 header 和页面内容；
 * - 本地播放页：播放页 webContents 加载，preload 仍是 player.cjs（角色 player）。
 * IPC 授权按页面登记角色（10.5）：管理页只能以主页面身份调用，本地播放页只能以播放页身份调用。
 */
export const DOWNLOADS_FILE = join(import.meta.dirname, '../../resources/downloads.html')
export const DOWNLOADS_URL = pathToFileURL(DOWNLOADS_FILE).href
export const LOCAL_PLAYER_FILE = join(import.meta.dirname, `../../resources/${LOCAL_PLAYER_PAGE}`)
export const LOCAL_PLAYER_URL = pathToFileURL(LOCAL_PLAYER_FILE).href

allowLocalPage(DOWNLOADS_URL, ['main'])
allowLocalPage(LOCAL_PLAYER_URL, ['player'])

/** 地址（含查询参数）是不是管理页 */
export function isDownloadsPage(url: string) {
  return url.split(/[?#]/)[0] === DOWNLOADS_URL
}

/** 地址是本地播放页时返回记录 ID 和起播时间 */
export function localPlayerOf(url: string): { id: string; t?: number } | null {
  if (url.split(/[?#]/)[0] !== LOCAL_PLAYER_URL) return null
  return parseLocalPlayerUrl(url)
}

/** 本地播放页地址：file://…/local-player.html?id=…[&t=…s] */
export function localPlayerUrl(id: string, t?: number) {
  const u = new URL(LOCAL_PLAYER_URL)
  for (const [k, v] of Object.entries(localPlayerQuery(id, t))) u.searchParams.set(k, v)
  return u.href
}

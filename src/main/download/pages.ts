import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LOCAL_PLAYER_PAGE, localPlayerQuery, parseLocalPlayerUrl } from '../../shared/download'
import { allowLocalPage } from '../ipc-router'

/**
 * 本地播放页（specs/2026-12-17-download-videos.md 11.3）：播放页 webContents 加载，preload 仍是 player.cjs（角色 player）。
 * 主进程代码打包成 app/main/index.js 一个文件，import.meta.dirname 是 app/main，resources/ 在它的上两级。
 * IPC 授权按页面登记角色（10.5）：本地播放页只能以播放页身份调用。
 * 下载管理是主页面上的 modal（2026-12-17 起），不是本地页面，不用登记。
 */
export const LOCAL_PLAYER_FILE = join(import.meta.dirname, `../../resources/${LOCAL_PLAYER_PAGE}`)
export const LOCAL_PLAYER_URL = pathToFileURL(LOCAL_PLAYER_FILE).href

allowLocalPage(LOCAL_PLAYER_URL, ['player'])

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

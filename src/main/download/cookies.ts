import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isYouTubeCookieDomain, toNetscapeCookies } from '../../shared/download'
import { log } from '../log'
import { youtubeSession } from '../session'

/** 目录名带进程号：清理残留时只删已经退出的进程留下的，不影响同时运行的其它实例（YTDC_USER_DATA） */
const PREFIX = `ytdc-ck-${process.pid}-`

export interface CookieFile {
  file: string
  /** 任务结束后删除（无论成功失败） */
  dispose(): Promise<void>
}

/**
 * 下载时使用登录信息（download 7.6，默认关闭）：每个任务启动前从 persist:youtube 读 youtube.com 域的 Cookie
 * （不导出 google.com 等其它域），写到 os.tmpdir()/ytdc-<随机>/cookies.txt，目录 0700、文件 0600。
 * yt-dlp 退出时会把 Cookie 写回这个文件，写回的内容直接丢弃，不同步回分区。
 * 没有 youtube.com 的 Cookie（未登录）时返回 null。
 */
export async function exportCookies(): Promise<CookieFile | null> {
  const cookies = (await youtubeSession().cookies.get({})).filter((c) => isYouTubeCookieDomain(c.domain))
  if (!cookies.length) return null
  const dir = await mkdtemp(join(tmpdir(), PREFIX))
  await chmod(dir, 0o700).catch(() => {})
  const file = join(dir, 'cookies.txt')
  await writeFile(file, toNetscapeCookies(cookies), { mode: 0o600 })
  return {
    file,
    dispose: () => rm(dir, { recursive: true, force: true }).catch((e: Error) => log.warn('[download] remove cookie file failed:', e.message)),
  }
}

function alive(pid: number) {
  if (pid === process.pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** 客户端启动时清理上次崩溃留下的临时 Cookie 目录 */
export async function cleanupCookieDirs() {
  let names: string[]
  try {
    names = await readdir(tmpdir())
  } catch {
    return
  }
  for (const name of names) {
    // mkdtemp 生成的是前缀加 6 位随机字符
    const m = /^ytdc-ck-(\d+)-[A-Za-z0-9]{6}$/.exec(name)
    if (!m || alive(Number(m[1]))) continue
    await rm(join(tmpdir(), name), { recursive: true, force: true }).catch(() => {})
  }
}

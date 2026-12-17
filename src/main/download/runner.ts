import { spawn, type ChildProcess } from 'node:child_process'
import { IS_WIN } from '../env'
import { log } from '../log'
import { childEnv } from './runtime'

/** stderr 保留的行数，用于错误分类（download 7.4） */
const STDERR_TAIL = 50
/** SIGTERM 之后这么久还没退出就 SIGKILL（download 7.8） */
const KILL_GRACE = 3000

export interface ProcessResult {
  code: number | null
  signal: NodeJS.Signals | null
  /** stderr 最后 50 行 */
  stderrTail: string[]
  /** 被 stop() 结束的 */
  stopped: boolean
  /** 超时被结束的 */
  timedOut: boolean
  /** 启动失败（可执行文件不存在、没有执行权限等） */
  spawnError?: string
}

export interface RunOptions {
  /** 每一行输出（stdout、stderr 都会调用） */
  onLine?(line: string, stream: 'stdout' | 'stderr'): void
  /** 收集 stdout 全文（探测用，有上限） */
  collectStdout?: boolean
  timeout?: number
}

/**
 * 结束整棵进程树（download 7.8）：
 * - macOS / Linux：spawn 时 detached，yt-dlp 单独成一个进程组；对整个组 SIGTERM，3s 后还没退出就 SIGKILL，
 *   yt-dlp 启动的 ffmpeg 和 JS 运行时一起结束；
 * - Windows：taskkill /PID <pid> /T /F。
 */
export function killTree(child: ChildProcess) {
  const pid = child.pid
  if (!pid || child.exitCode !== null || child.signalCode !== null) return
  if (IS_WIN) {
    const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    k.on('error', () => child.kill())
    return
  }
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig)
    } catch {
      try {
        child.kill(sig)
      } catch {
        // 已经退出
      }
    }
  }
  signal('SIGTERM')
  const t = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) signal('SIGKILL')
  }, KILL_GRACE)
  child.once('exit', () => clearTimeout(t))
}

/** 按行切分输出：yt-dlp 用 --newline，进度也是一行一条；Windows 的 \r\n 一并处理 */
function lineSplitter(fn: (line: string) => void) {
  let buf = ''
  return {
    push(chunk: string) {
      buf += chunk
      let i: number
      while ((i = buf.search(/\r?\n|\r/)) >= 0) {
        const line = buf.slice(0, i)
        const m = /\r?\n|\r/.exec(buf.slice(i))!
        buf = buf.slice(i + m[0].length)
        if (line) fn(line)
      }
      // 防止没有换行的超长输出撑爆内存
      if (buf.length > 1_000_000) buf = buf.slice(-100_000)
    },
    flush() {
      if (buf) fn(buf)
      buf = ''
    },
  }
}

/**
 * 运行一个 yt-dlp（或组件自检）进程。参数数组 spawn，不经过 shell（download 15）。
 * Windows 上 windowsHide：yt-dlp 是控制台程序，它的子进程共用这个隐藏的控制台，不会闪窗口。
 */
export class ProcessRun {
  private child: ChildProcess | null = null
  private stopping = false
  private timedOut = false
  private stdout: string[] = []
  private stdoutSize = 0
  readonly done: Promise<ProcessResult>

  constructor(file: string, args: string[], opts: RunOptions = {}) {
    this.done = new Promise((resolve) => {
      const tail: string[] = []
      let child: ChildProcess
      try {
        child = spawn(file, args, {
          env: childEnv(),
          detached: !IS_WIN,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (e) {
        resolve({ code: null, signal: null, stderrTail: [], stopped: false, timedOut: false, spawnError: (e as Error).message })
        return
      }
      this.child = child
      let timer: NodeJS.Timeout | null = null
      if (opts.timeout) {
        timer = setTimeout(() => {
          this.timedOut = true
          killTree(child)
        }, opts.timeout)
      }
      const out = lineSplitter((line) => opts.onLine?.(line, 'stdout'))
      const err = lineSplitter((line) => {
        tail.push(line)
        if (tail.length > STDERR_TAIL) tail.shift()
        opts.onLine?.(line, 'stderr')
      })
      child.stdout!.setEncoding('utf8')
      child.stderr!.setEncoding('utf8')
      child.stdout!.on('data', (chunk: string) => {
        if (opts.collectStdout && this.stdoutSize < 64 * 1024 * 1024) {
          this.stdout.push(chunk)
          this.stdoutSize += chunk.length
        }
        if (opts.onLine) out.push(chunk)
      })
      child.stderr!.on('data', (chunk: string) => err.push(chunk))
      let spawnError: string | undefined
      child.on('error', (e) => {
        spawnError = e.message
        log.warn(`[download] spawn failed: ${e.message}`)
      })
      child.on('close', (code, signal) => {
        if (timer) clearTimeout(timer)
        out.flush()
        err.flush()
        this.child = null
        resolve({ code, signal, stderrTail: tail, stopped: this.stopping, timedOut: this.timedOut, spawnError })
      })
    })
  }

  get pid() {
    return this.child?.pid
  }

  get running() {
    return !!this.child
  }

  /** 收集到的 stdout 全文 */
  stdoutText() {
    return this.stdout.join('')
  }

  /** 结束进程树，等它退出（最多等 KILL_GRACE + 1s） */
  async stop(): Promise<void> {
    const child = this.child
    if (!child) return
    this.stopping = true
    killTree(child)
    await Promise.race([this.done, new Promise((r) => setTimeout(r, KILL_GRACE + 1000))])
  }
}

import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { downloadResumable, parseContentRange, sha256File, TransferError } from '../../src/main/download/transfer'

function payload(size = 300_000) {
  const data = Buffer.allocUnsafe(size)
  for (let i = 0; i < size; i++) data[i] = (i * 31 + (i >> 7)) & 0xff
  return { data, sha256: createHash('sha256').update(data).digest('hex') }
}

async function tempPart(sha256: string) {
  const dir = await mkdtemp(join(tmpdir(), 'ytdc-transfer-'))
  return { dir, part: join(dir, `${sha256}.part`) }
}

interface TestServer {
  url: string
  close(): Promise<void>
}

/** 本地 HTTP 服务器：handler 自己决定怎么响应；测试结束关掉所有连接，避免 Playwright 挂住 */
async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>): Promise<TestServer> {
  const sockets = new Set<import('node:net').Socket>()
  const server = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => res.destroy())
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/file.zip`,
    async close() {
      for (const s of sockets) s.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/** 测试里用 Node 的 fetch；cache 参数只有 Electron 的 session.fetch 需要 */
const nodeFetch: typeof fetch = (input, init) => fetch(input, { headers: init?.headers, signal: init?.signal })

function rangeStart(req: IncomingMessage): number | null {
  const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
  return m ? Number(m[1]) : null
}

function sendFull(res: ServerResponse, data: Buffer, chunked = false) {
  const headers: Record<string, string> = { 'Content-Type': 'application/zip' }
  if (!chunked) headers['Content-Length'] = String(data.length)
  res.writeHead(200, headers)
  res.end(data)
}

function sendRange(res: ServerResponse, data: Buffer, start: number) {
  if (start >= data.length) {
    res.writeHead(416, { 'Content-Range': `bytes */${data.length}` })
    res.end()
    return
  }
  const body = data.subarray(start)
  res.writeHead(206, {
    'Content-Type': 'application/zip',
    'Content-Length': String(body.length),
    'Content-Range': `bytes ${start}-${data.length - 1}/${data.length}`,
  })
  res.end(body)
}

test('parseContentRange accepts valid ranges and rejects malformed or inconsistent ones', () => {
  expect(parseContentRange('bytes 100-199/200')).toEqual({ start: 100, end: 199, total: 200 })
  expect(parseContentRange('bytes 0-0/*')).toEqual({ start: 0, end: 0 })
  expect(parseContentRange('bytes 0-0/1')).toEqual({ start: 0, end: 0, total: 1 })
  for (const bad of [null, '', 'bytes */200', 'bytes 5-3/10', 'bytes 0-10/10', 'bytes -1-3/10', 'items 0-1/2']) {
    expect(parseContentRange(bad), String(bad)).toBeNull()
  }
})

test('a download that ends cleanly early resumes with Range instead of starting over', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  const cut = 100_000
  const requests: (string | undefined)[] = []
  const retries: { attempt: number; downloaded: number }[] = []
  const reported: number[] = []
  const server = await serve((req, res) => {
    requests.push(req.headers.range)
    if (req.headers.range) {
      const start = rangeStart(req)!
      expect(start).toBe(cut)
      sendRange(res, data, start)
    } else {
      // 没有 Content-Length（chunked），正常结束但只有一半：旧代码只会报 SHA-256 不对，新代码应识别成中断并续传
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Transfer-Encoding': 'chunked' })
      res.write(data.subarray(0, cut))
      res.end()
    }
  })
  try {
    const size = await downloadResumable({
      url: server.url,
      sha256,
      part,
      size: data.length,
      fetch: nodeFetch,
      attempts: 3,
      retryBaseDelay: 1,
      onBytes: (n) => reported.push(n),
      onRetry: (r) => retries.push({ attempt: r.attempt, downloaded: r.downloaded }),
    })
    expect(size).toBe(data.length)
    expect(await readFile(part)).toEqual(data)
    expect(requests).toEqual([undefined, `bytes=${cut}-`])
    expect(retries).toEqual([{ attempt: 1, downloaded: cut }])
    expect(reported.at(-1)).toBe(data.length)
    // 重试开始时会先报告已有进度，进度不会从 0 重新开始
    expect(reported).toContain(cut)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('when the server ignores Range (200) the partial file is discarded and rewritten without duplication', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  const prefix = 120_000
  await writeFile(part, data.subarray(0, prefix))
  const requests: (string | undefined)[] = []
  const logs: string[] = []
  const server = await serve((req, res) => {
    requests.push(req.headers.range)
    sendFull(res, data)
  })
  try {
    const size = await downloadResumable({
      url: server.url,
      sha256,
      part,
      size: data.length,
      fetch: nodeFetch,
      attempts: 1,
      idleTimeout: 500,
      onLog: (m) => logs.push(m),
    })
    expect(size).toBe(data.length)
    expect(await readFile(part)).toEqual(data)
    expect(requests).toEqual([`bytes=${prefix}-`])
    expect(logs.some((m) => m.includes('did not honor Range'))).toBe(true)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('an idle connection times out, retries and resumes from the partial file', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  const cut = 60_000
  const requests: (string | undefined)[] = []
  const retries: { reason: string; downloaded: number }[] = []
  let first = true
  const server = await serve((req, res) => {
    requests.push(req.headers.range)
    if (first) {
      first = false
      // 发一半后既不结束也不断开：以前 30 分钟总超时到点整个重下，现在按"空闲 60s"中断，测试里改成 80ms
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(data.length) })
      res.write(data.subarray(0, cut))
      return
    }
    sendRange(res, data, rangeStart(req)!)
  })
  try {
    const started = Date.now()
    const size = await downloadResumable({
      url: server.url,
      sha256,
      part,
      size: data.length,
      fetch: nodeFetch,
      attempts: 2,
      idleTimeout: 80,
      retryBaseDelay: 1,
      onRetry: (r) => retries.push({ reason: r.reason, downloaded: r.downloaded }),
    })
    expect(size).toBe(data.length)
    expect(Date.now() - started).toBeLessThan(5_000)
    expect(requests).toEqual([undefined, `bytes=${cut}-`])
    expect(retries).toHaveLength(1)
    expect(retries[0].reason).toContain('timeout')
    expect(retries[0].downloaded).toBe(cut)
    expect(await readFile(part)).toEqual(data)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('HTTP 5xx is retried; a 404 is not retried and keeps the status in the error', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  let calls = 0
  const server = await serve((_req, res) => {
    calls++
    if (calls === 1) {
      res.writeHead(503)
      res.end('busy')
      return
    }
    sendFull(res, data)
  })
  try {
    const size = await downloadResumable({
      url: server.url,
      sha256,
      part,
      fetch: nodeFetch,
      attempts: 3,
      retryBaseDelay: 1,
    })
    expect(size).toBe(data.length)
    expect(calls).toBe(2)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }

  let notFoundCalls = 0
  const missing = await serve((_req, res) => {
    notFoundCalls++
    res.writeHead(404)
    res.end('missing')
  })
  try {
    const err = await downloadResumable({
      url: missing.url,
      sha256,
      part,
      fetch: nodeFetch,
      attempts: 4,
      retryBaseDelay: 1,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(TransferError)
    const t = err as TransferError
    expect(t.kind).toBe('network')
    expect(t.message).toContain('HTTP 404')
    expect(t.attempts).toBe(1)
    expect(notFoundCalls).toBe(1)
  } finally {
    await missing.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('a complete download with the wrong SHA-256 is retried once from scratch, then reported as verify', async () => {
  const { data } = payload()
  const wrongSha = '0'.repeat(64)
  const { dir, part } = await tempPart(wrongSha)
  let calls = 0
  const server = await serve((_req, res) => {
    calls++
    sendFull(res, data)
  })
  try {
    const err = await downloadResumable({
      url: server.url,
      sha256: wrongSha,
      part,
      size: data.length,
      fetch: nodeFetch,
      attempts: 4,
      retryBaseDelay: 1,
      idleTimeout: 500,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(TransferError)
    const t = err as TransferError
    expect(t.kind).toBe('verify')
    expect(t.message).toContain('SHA-256 mismatch')
    expect(t.attempts).toBe(2)
    expect(calls).toBe(2)
    expect(t.downloaded).toBe(0)
    expect(await stat(part).catch(() => null)).toBeNull()
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('an already complete part file is accepted via 416 without downloading the body again', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  await writeFile(part, data)
  let calls = 0
  const server = await serve((_req, res) => {
    calls++
    res.writeHead(416, { 'Content-Range': `bytes */${data.length}` })
    res.end()
  })
  try {
    // 不给已知体积，走的是请求后 416 再本地校验的路径
    const size = await downloadResumable({
      url: server.url,
      sha256,
      part,
      fetch: nodeFetch,
      attempts: 2,
      retryBaseDelay: 1,
    })
    expect(size).toBe(data.length)
    expect(calls).toBe(1)
    expect(await sha256File(part)).toBe(sha256)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('when every attempt fails the error keeps how many bytes were saved for the next resume', async () => {
  const { data, sha256 } = payload()
  const { dir, part } = await tempPart(sha256)
  const cut = 90_000
  let calls = 0
  const server = await serve((_req, res) => {
    calls++
    if (calls === 1) {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Transfer-Encoding': 'chunked' })
      res.write(data.subarray(0, cut))
      res.end()
      return
    }
    res.writeHead(503)
    res.end('busy')
  })
  try {
    const err = await downloadResumable({
      url: server.url,
      sha256,
      part,
      size: data.length,
      fetch: nodeFetch,
      attempts: 2,
      retryBaseDelay: 1,
      idleTimeout: 500,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(TransferError)
    const t = err as TransferError
    expect(t.kind).toBe('network')
    expect(t.attempts).toBe(2)
    expect(t.downloaded).toBe(cut)
    expect(calls).toBe(2)
    expect((await stat(part)).size).toBe(cut)
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

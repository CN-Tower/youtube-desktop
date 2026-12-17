import { expect, test } from '@playwright/test'
import {
  aggregateProgress,
  buildArgs,
  buildProbeArgs,
  classifyError,
  createProgressTracker,
  downloadTarget,
  fileExt,
  filterLibrary,
  isDownloadQuality,
  isRecordId,
  isTaskFile,
  isVideoId,
  isWatched,
  localPlayerQuery,
  normalizeRecord,
  outputStem,
  parseDownloadsFile,
  parseLine,
  parseLocalPlayerUrl,
  parseRange,
  parseStartTime,
  probeSummary,
  proxyFromPac,
  pruneRecords,
  qualityArgs,
  qualityLabel,
  redactArgs,
  resolutionLabel,
  resumePosition,
  sortLibrary,
  suggestsComponentUpdate,
  summarizeFormats,
  taskFileMarker,
  toNetscapeCookies,
  toTask,
  trackLine,
  type DownloadArgsOptions,
  type DownloadRecord,
  type ProgressTracker,
} from '../../src/shared/download'

const ID = 'aqz-KE-bpKQ'
const WATCH = `https://www.youtube.com/watch?v=${ID}`

// =============================================================================
// downloadTarget（download 5.2）
// =============================================================================

test('downloadTarget rebuilds watch / shorts / live / youtu.be / embed into a bare watch url', () => {
  const ok = (raw: string, id = ID) => expect(downloadTarget(raw), raw).toEqual({ videoId: id, url: `https://www.youtube.com/watch?v=${id}` })
  ok(WATCH)
  ok(`https://m.youtube.com/watch?v=${ID}`)
  ok(`https://www.youtube.com/shorts/${ID}`)
  ok(`https://www.youtube.com/live/${ID}?feature=share`)
  ok(`https://youtu.be/${ID}?t=42`)
  ok(`https://www.youtube.com/embed/${ID}`)
})

test('downloadTarget drops list, t and every other parameter', () => {
  expect(downloadTarget(`${WATCH}&list=PL0123456789&index=3&t=30s&pp=abc`)?.url).toBe(WATCH)
})

test('downloadTarget rejects playlists without v, external urls and bad ids', () => {
  expect(downloadTarget('https://www.youtube.com/watch?list=PL0123456789')).toBeNull()
  expect(downloadTarget(`https://example.com/watch?v=${ID}`)).toBeNull()
  expect(downloadTarget('https://www.youtube.com/watch?v=abc123')).toBeNull() // classify 接受 6~20 位，下载只接受 11 位
  expect(downloadTarget('https://www.youtube.com/watch?v=abcdefghijklm')).toBeNull()
  expect(downloadTarget('https://www.youtube.com/results?search_query=x')).toBeNull()
  expect(downloadTarget('file:///etc/passwd')).toBeNull()
  expect(downloadTarget('--exec rm')).toBeNull()
  expect(downloadTarget(42)).toBeNull()
  expect(downloadTarget(undefined)).toBeNull()
})

test('video id, record id and quality guards', () => {
  expect(isVideoId(ID)).toBe(true)
  expect(isVideoId('aqz-KE-bpK!')).toBe(false)
  expect(isRecordId('0123456789abcdef')).toBe(true)
  expect(isRecordId('0123456789ABCDEF')).toBe(false)
  expect(isRecordId('../../etc')).toBe(false)
  expect(isDownloadQuality('1080')).toBe(true)
  expect(isDownloadQuality('audio-m4a')).toBe(true)
  expect(isDownloadQuality(1080)).toBe(false)
  expect(isDownloadQuality('4320')).toBe(false)
})

// =============================================================================
// buildArgs（download 7.1、7.3）
// =============================================================================

const BASE: DownloadArgsOptions = {
  cacheDir: '/u/components/cache',
  jsRuntime: '/Applications/YouTube Desktop.app/Contents/Frameworks/YouTube Desktop Helper.app/Contents/MacOS/YouTube Desktop Helper',
  ffmpegDir: '/u/components/ffmpeg/9.1',
  proxy: 'http://127.0.0.1:7890',
  url: WATCH,
  quality: '1080',
  dir: '/Users/me/Downloads',
  tag: 1,
  thumbDir: '/u/downloads/thumbs',
  recordId: '0123456789abcdef',
}

/** 选项后面跟的值 */
function valueOf(args: string[], flag: string) {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1] : undefined
}
function valuesOf(args: string[], flag: string) {
  return args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []))
}

test('buildArgs puts the url last, right after --', () => {
  const args = buildArgs(BASE)
  expect(args.slice(-2)).toEqual(['--', WATCH])
  expect(args.filter((a) => a === '--')).toHaveLength(1)
})

test('buildArgs ignores user config, pins the JS runtime and passes the proxy', () => {
  const args = buildArgs(BASE)
  expect(args.slice(0, 2)).toEqual(['--ignore-config', '--no-plugin-dirs'])
  expect(valueOf(args, '--cache-dir')).toBe(BASE.cacheDir)
  // 先清掉默认的 Deno，再指定 Electron（7.2）
  expect(args.indexOf('--no-js-runtimes')).toBeLessThan(args.indexOf('--js-runtimes'))
  expect(valueOf(args, '--js-runtimes')).toBe(`node:${BASE.jsRuntime}`)
  expect(valueOf(args, '--ffmpeg-location')).toBe(BASE.ffmpegDir)
  expect(valueOf(args, '--proxy')).toBe('http://127.0.0.1:7890')
  for (const flag of ['--no-playlist', '--no-mtime', '--windows-filenames', '--newline', '--progress', '--no-simulate']) expect(args).toContain(flag)
  expect(valueOf(args, '--color')).toBe('never')
  expect(valueOf(args, '--progress-delta')).toBe('0.5')
  expect(args).not.toContain('--remote-components')
})

test('buildArgs passes an empty proxy for direct connections', () => {
  expect(valueOf(buildArgs({ ...BASE, proxy: '' }), '--proxy')).toBe('')
})

test('buildArgs only passes --cookies when a cookie file is given', () => {
  expect(buildArgs(BASE)).not.toContain('--cookies')
  const args = buildArgs({ ...BASE, cookiesFile: '/tmp/ytdc-x/cookies.txt' })
  expect(valueOf(args, '--cookies')).toBe('/tmp/ytdc-x/cookies.txt')
  expect(args.indexOf('--cookies')).toBeLessThan(args.indexOf('--'))
})

test('buildArgs output templates: save dir, tag suffix and thumbnails named by record id', () => {
  const args = buildArgs(BASE)
  expect(valuesOf(args, '-P')).toEqual(['/Users/me/Downloads', 'thumbnail:/u/downloads/thumbs'])
  expect(valuesOf(args, '-o')).toEqual(['%(title).150B [%(id)s].%(ext)s', 'thumbnail:0123456789abcdef.%(ext)s'])
  expect(valuesOf(buildArgs({ ...BASE, tag: 3 }), '-o')[0]).toBe('%(title).150B [%(id)s] (3).%(ext)s')
  expect(outputStem(1)).toBe('%(title).150B [%(id)s]')
  expect(outputStem(2)).toBe('%(title).150B [%(id)s] (2)')
  expect(args).toContain('--write-thumbnail')
  expect(valueOf(args, '--convert-thumbnails')).toBe('jpg')
})

test('buildArgs progress templates and -O prints use the YTDC_ prefixes', () => {
  const args = buildArgs(BASE)
  const templates = valuesOf(args, '--progress-template')
  expect(templates[0]).toMatch(/^download:YTDC_P %\(progress\.\{status,downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta,fragment_index,fragment_count\}\)j %\(info\.format_id\)j$/)
  expect(templates[1]).toBe('postprocess:YTDC_PP %(progress.{status,postprocessor})j')
  const prints = valuesOf(args, '-O')
  expect(prints[0]).toBe('video:YTDC_INFO %(.{id,title,channel,duration,live_status,format_id,filesize_approx,width,height})j')
  expect(prints[1]).toBe('after_move:YTDC_FILE %(filepath)j')
})

test('qualityArgs for every quality (download 7.3)', () => {
  expect(qualityArgs('best')).toEqual(['-f', 'bv*+ba/b', '-S', 'res,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4', '--embed-metadata'])
  for (const q of ['2160', '1440', '1080', '720', '480', '360'] as const) {
    expect(qualityArgs(q), q).toEqual(['-f', 'bv*+ba/b', '-S', `res:${q},vcodec:h264,acodec:aac`, '--merge-output-format', 'mp4', '--embed-metadata'])
  }
  expect(qualityArgs('audio-m4a')).toEqual(['-f', 'ba[ext=m4a]/ba', '-x', '--audio-format', 'm4a', '--embed-thumbnail', '--embed-metadata'])
  expect(qualityArgs('audio-mp3')).toEqual(['-f', 'ba', '-x', '--audio-format', 'mp3', '--audio-quality', '0', '--embed-thumbnail', '--embed-metadata'])
  // buildArgs 里带着对应的画质参数
  const args = buildArgs({ ...BASE, quality: 'audio-mp3' })
  expect(valueOf(args, '--audio-format')).toBe('mp3')
  expect(args).not.toContain('--merge-output-format')
})

test('buildProbeArgs: common args plus -J, no quality / output / progress args', () => {
  const args = buildProbeArgs({ ...BASE, cookiesFile: '/tmp/c.txt' })
  expect(args.slice(-3)).toEqual(['-J', '--', WATCH])
  expect(args).toContain('--ignore-config')
  expect(valueOf(args, '--cookies')).toBe('/tmp/c.txt')
  for (const flag of ['-f', '-S', '-o', '-P', '-O', '--progress-template', '--write-thumbnail']) expect(args, flag).not.toContain(flag)
})

test('redactArgs hides cookie and proxy values', () => {
  const args = buildArgs({ ...BASE, cookiesFile: '/tmp/ytdc-x/cookies.txt' })
  const out = redactArgs(args)
  expect(valueOf(out, '--cookies')).toBe('<redacted>')
  expect(valueOf(out, '--proxy')).toBe('<redacted>')
  expect(out.join(' ')).not.toContain('cookies.txt')
  expect(out.join(' ')).not.toContain('7890')
  expect(out).toHaveLength(args.length)
  expect(valueOf(out, '--cache-dir')).toBe(BASE.cacheDir)
})

// =============================================================================
// parseLine / 进度（download 7.4）。样例是 yt-dlp 2026.12.12 的真实输出（2026-12-17，aqz-KE-bpKQ）
// =============================================================================

/** 360p：单文件格式 18（stdout） */
const SINGLE_OUT = [
  'YTDC_INFO {"id": "aqz-KE-bpKQ", "title": "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film", "channel": "Blender", "duration": 635, "live_status": "not_live", "format_id": "18", "filesize_approx": 30076497, "width": 640, "height": 360}',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 1024, "total_bytes": 30073110} "18"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 261120, "total_bytes": 30073110, "speed": 1646717.0063645425, "eta": 18} "18"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 20412488, "total_bytes": 30073110} "18"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 30073110, "total_bytes": 30073110, "speed": 4495014.357753573, "eta": 0} "18"',
  'YTDC_P {"status": "finished", "downloaded_bytes": 30073110, "total_bytes": 30073110, "speed": 3876580.147925356} "18"',
  'YTDC_FILE "/tmp/ytdc-m0/out/Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film [aqz-KE-bpKQ].mp4"',
]

/** 后处理的进度写在 stderr 上 */
const SINGLE_ERR = [
  'WARNING: Unknown codec iamf.001.001.Opus',
  'YTDC_PP {"status": "started", "postprocessor": "ThumbnailsConvertor"}',
  'YTDC_PP {"status": "finished", "postprocessor": "ThumbnailsConvertor"}',
  'YTDC_PP {"status": "started", "postprocessor": "Metadata"}',
  'YTDC_PP {"status": "finished", "postprocessor": "Metadata"}',
  'YTDC_PP {"status": "started", "postprocessor": "MoveFiles"}',
  'YTDC_PP {"status": "finished", "postprocessor": "MoveFiles"}',
]

/** 480p：视频 135 + 音频 258，第一次被中途结束后续传（dl3：135 从 20893301 字节继续） */
const MERGED_INFO =
  'YTDC_INFO {"id": "aqz-KE-bpKQ", "title": "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film", "channel": "Blender", "duration": 635, "live_status": "not_live", "format_id": "135+258", "filesize_approx": 62945940, "width": 854, "height": 480}'
const MERGED_OUT = [
  MERGED_INFO,
  'YTDC_P {"status": "downloading", "downloaded_bytes": 20893301, "total_bytes": 32178329, "speed": 41398.871243228656, "eta": 272} "135"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 25085557, "total_bytes": 32178329, "speed": 4334776.315018042, "eta": 1} "135"',
  'YTDC_P {"status": "finished", "downloaded_bytes": 32178329, "total_bytes": 32178329, "speed": 10242773.236648548} "135"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 1024, "total_bytes": 30767611, "speed": 570835.6321105795, "eta": 54} "258"',
  'YTDC_P {"status": "downloading", "downloaded_bytes": 8387584, "total_bytes": 30767611, "speed": 4722975.806755263, "eta": 4} "258"',
  'YTDC_P {"status": "finished", "downloaded_bytes": 30767611, "total_bytes": 30767611, "speed": 4450777.663893511} "258"',
  'YTDC_FILE "/tmp/ytdc-m0/out2/Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film [aqz-KE-bpKQ].mp4"',
]
const MERGED_ERR_MERGER = ['YTDC_PP {"status": "started", "postprocessor": "Merger"}', 'YTDC_PP {"status": "finished", "postprocessor": "Merger"}']

function feed(t: ProgressTracker, lines: string[]) {
  for (const l of lines) {
    const p = parseLine(l)
    if (p) trackLine(t, p)
  }
}

test('parseLine reads YTDC_INFO', () => {
  expect(parseLine(MERGED_INFO)).toEqual({
    kind: 'info',
    info: {
      id: ID,
      title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
      channel: 'Blender',
      duration: 635,
      live_status: 'not_live',
      format_id: '135+258',
      filesize_approx: 62945940,
      width: 854,
      height: 480,
    },
  })
})

test('parseLine reads YTDC_P; missing fields are omitted by yt-dlp and come back undefined', () => {
  const p = parseLine(SINGLE_OUT[1])
  expect(p).toEqual({
    kind: 'progress',
    formatId: '18',
    progress: {
      status: 'downloading',
      downloaded_bytes: 1024,
      total_bytes: 30073110,
      total_bytes_estimate: undefined,
      speed: undefined,
      eta: undefined,
      fragment_index: undefined,
      fragment_count: undefined,
    },
  })
  const q = parseLine(SINGLE_OUT[2])
  expect(q?.kind === 'progress' && q.progress.speed).toBeCloseTo(1646717.0063645425)
  expect(q?.kind === 'progress' && q.progress.eta).toBe(18)
})

test('parseLine reads YTDC_PP, YTDC_FILE, tolerates CRLF and ignores other lines', () => {
  expect(parseLine(SINGLE_ERR[3])).toEqual({ kind: 'postprocess', status: 'started', postprocessor: 'Metadata' })
  expect(parseLine(`${SINGLE_OUT[6]}\r`)).toEqual({
    kind: 'file',
    path: '/tmp/ytdc-m0/out/Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film [aqz-KE-bpKQ].mp4',
  })
  expect(parseLine('WARNING: Unknown codec iamf.001.001.Opus')).toBeNull()
  expect(parseLine('[download] Destination: x.mp4')).toBeNull()
  expect(parseLine('YTDC_P not json "18"')).toBeNull()
  expect(parseLine('YTDC_INFO {broken')).toBeNull()
  expect(parseLine('YTDC_FILE ""')).toBeNull()
  expect(parseLine('YTDC_FILE 42')).toBeNull()
})

test('parseLine: format id that is not a string becomes empty', () => {
  const p = parseLine('YTDC_P {"status": "downloading", "downloaded_bytes": 5} null')
  expect(p?.kind === 'progress' && p.formatId).toBe('')
})

test('progress before any output is the extract phase', () => {
  const t = createProgressTracker(false)
  expect(aggregateProgress(t)).toEqual({ phase: 'extract' })
  feed(t, [SINGLE_OUT[0]])
  expect(aggregateProgress(t)).toEqual({ phase: 'extract' })
})

test('single-file download: progress over the YTDC_INFO estimate, then post-processing', () => {
  const t = createProgressTracker(false)
  feed(t, SINGLE_OUT.slice(0, 3))
  const s = aggregateProgress(t)
  expect(s.phase).toBe('video')
  expect(s.progress).toBeCloseTo(261120 / 30076497, 6)
  expect(s.eta).toBe(18)
  expect(s.speed).toBeCloseTo(1646717.0063645425)
  // 缺 speed / eta 的行把它们清掉
  feed(t, [SINGLE_OUT[3]])
  expect(aggregateProgress(t).speed).toBeUndefined()
  feed(t, SINGLE_OUT.slice(4))
  const done = aggregateProgress(t)
  // 没进入后处理前不显示 100%
  expect(done.progress).toBeLessThan(1)
  expect(done.progress).toBeGreaterThan(0.99)
  expect(done.speed).toBeUndefined()
  // 缩略图转换不算后处理阶段
  feed(t, SINGLE_ERR.slice(0, 3))
  expect(aggregateProgress(t).phase).toBe('video')
  feed(t, [SINGLE_ERR[3]])
  expect(aggregateProgress(t)).toEqual({ phase: 'post', progress: 1 })
})

test('merged download: video then audio, progress keeps growing, Merger is post', () => {
  const t = createProgressTracker(false)
  feed(t, MERGED_OUT.slice(0, 2))
  let s = aggregateProgress(t)
  expect(s.phase).toBe('video')
  expect(s.progress).toBeCloseTo(20893301 / 62945940, 6)
  feed(t, MERGED_OUT.slice(2, 4))
  const afterVideo = aggregateProgress(t).progress!
  expect(afterVideo).toBeCloseTo(32178329 / 62945940, 6)
  feed(t, [MERGED_OUT[4]])
  s = aggregateProgress(t)
  expect(s.phase).toBe('audio')
  expect(s.progress).toBeCloseTo((32178329 + 1024) / 62945940, 6)
  expect(s.progress!).toBeGreaterThan(afterVideo)
  feed(t, MERGED_OUT.slice(5, 7))
  expect(aggregateProgress(t).progress).toBeCloseTo(0.999, 6)
  feed(t, [MERGED_ERR_MERGER[0]])
  expect(aggregateProgress(t)).toEqual({ phase: 'post', progress: 1 })
})

test('resumed download whose video stream was already complete counts the skipped bytes', () => {
  const t = createProgressTracker(false)
  feed(t, [MERGED_INFO, MERGED_OUT[5]])
  const s = aggregateProgress(t)
  expect(s.phase).toBe('audio')
  // 跳过的视频流按总估计减去音频流估算：62945940 - 30767611
  expect(s.progress).toBeCloseTo((32178329 + 8387584) / 62945940, 6)
})

test('without an estimate the known stream totals are used', () => {
  const t = createProgressTracker(false)
  feed(t, ['YTDC_INFO {"id": "aqz-KE-bpKQ", "format_id": "18"}', 'YTDC_P {"status": "downloading", "downloaded_bytes": 250, "total_bytes": 1000} "18"'])
  expect(aggregateProgress(t).progress).toBeCloseTo(0.25)
  const e = createProgressTracker(false)
  feed(e, ['YTDC_P {"status": "downloading", "downloaded_bytes": 300, "total_bytes_estimate": 1200} "230"'])
  expect(aggregateProgress(e).progress).toBeCloseTo(0.25)
})

test('fragment downloads without byte totals fall back to the fragment index', () => {
  const t = createProgressTracker(false)
  feed(t, ['YTDC_P {"status": "downloading", "downloaded_bytes": 123456, "fragment_index": 3, "fragment_count": 12} "230"'])
  expect(aggregateProgress(t).progress).toBeCloseTo(0.25)
  // 什么都不知道时进度为空，不显示 100%
  const n = createProgressTracker(false)
  feed(n, ['YTDC_P {"status": "downloading", "downloaded_bytes": 123456} "230"'])
  expect(aggregateProgress(n).progress).toBeUndefined()
})

test('audio-only downloads report the audio phase', () => {
  const t = createProgressTracker(true)
  feed(t, [
    'YTDC_INFO {"id": "aqz-KE-bpKQ", "format_id": "258", "filesize_approx": 30767611}',
    'YTDC_P {"status": "downloading", "downloaded_bytes": 1024, "total_bytes": 30767611} "258"',
  ])
  expect(aggregateProgress(t).phase).toBe('audio')
  feed(t, ['YTDC_PP {"status": "started", "postprocessor": "ExtractAudio"}'])
  expect(aggregateProgress(t).phase).toBe('post')
})

// =============================================================================
// classifyError（download 7.7）
// =============================================================================

/** 2026-12-17 实测的真实输出（代理出口被要求验证） */
const BOT_CHECK = [
  'WARNING: [youtube] No title found in player responses; falling back to title from initial data. Other metadata may also be missing',
  'ERROR: [youtube] aqz-KE-bpKQ: Sign in to confirm you’re not a bot. This helps protect our community. Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies. Also see  https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies  for tips on effectively exporting YouTube cookies',
]

test('classifyError: real bot check output', () => {
  const r = classifyError(BOT_CHECK)
  expect(r.code).toBe('bot-check')
  expect(r.line.startsWith('ERROR: [youtube] aqz-KE-bpKQ: Sign in to confirm')).toBe(true)
  expect(r.line.length).toBeLessThanOrEqual(300)
})

test('classifyError: one sample per error code', () => {
  const code = (line: string) => classifyError(['WARNING: something', line]).code
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Sign in to confirm your age. This video may be inappropriate for some users.')).toBe('login-required')
  expect(code("ERROR: [youtube] xxxxxxxxxxx: Private video. Sign in if you've been granted access to this video")).toBe('login-required')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Join this channel to get access to members-only content like this video, and other exclusive perks.')).toBe(
    'login-required',
  )
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Video unavailable. The uploader has not made this video available in your country')).toBe('unavailable')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Video unavailable. This video has been removed by the uploader')).toBe('unavailable')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: This live event will begin in 3 hours.')).toBe('live')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: This video is DRM protected')).toBe('drm')
  expect(code('ERROR: unable to download video data: HTTP Error 403: Forbidden')).toBe('http-403')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Signature extraction failed: Some formats may be missing')).toBe('extractor')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Requested format is not available. Use --list-formats for a list of available formats')).toBe('extractor')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Unable to extract yt initial data')).toBe('extractor')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: n challenge solving failed')).toBe('extractor')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: No supported JavaScript runtime could be found')).toBe('js-runtime')
  expect(code('ERROR: [youtube] xxxxxxxxxxx: Unable to download API page: <urlopen error [Errno 61] Connection refused>')).toBe('network')
  expect(code("ERROR: [youtube] xxxxxxxxxxx: Unable to download webpage: ('Unable to connect to proxy', OSError('Tunnel connection failed: 502'))")).toBe('network')
  expect(code('ERROR: [download] Got error: The read operation timed out')).toBe('network')
  expect(code('ERROR: [Errno 8] nodename nor servname provided, or not known (caused by getaddrinfo failed)')).toBe('network')
  expect(code('ERROR: unable to write data: [Errno 28] No space left on device')).toBe('disk')
  expect(code("ERROR: unable to open for writing: [Errno 13] Permission denied: '/Volumes/x/a.part'")).toBe('disk')
  expect(code('ERROR: Postprocessing: Conversion failed!')).toBe('ffmpeg')
  expect(code('ERROR: ffmpeg not found. Please install or provide the path using --ffmpeg-location')).toBe('ffmpeg')
  expect(code('ERROR: something nobody has seen before')).toBe('unknown')
})

test('classifyError keeps the last ERROR line, truncated', () => {
  const long = `ERROR: ${'x'.repeat(500)}`
  const r = classifyError(['ERROR: first', 'WARNING: w', long])
  expect(r.line).toBe(long.slice(0, 300))
  expect(classifyError(['WARNING: only warnings'])).toEqual({ code: 'unknown', line: '' })
  expect(classifyError([])).toEqual({ code: 'unknown', line: '' })
})

test('classifyError looks at every line when there is no ERROR line', () => {
  expect(classifyError(['Traceback (most recent call last):', 'OSError: [Errno 28] No space left on device']).code).toBe('disk')
})

test('extractor and http-403 failures suggest a component update', () => {
  expect(suggestsComponentUpdate('extractor')).toBe(true)
  expect(suggestsComponentUpdate('http-403')).toBe(true)
  expect(suggestsComponentUpdate('network')).toBe(false)
  expect(suggestsComponentUpdate('bot-check')).toBe(false)
})

// =============================================================================
// proxyFromPac（download 7.5）
// =============================================================================

test('proxyFromPac converts every resolveProxy form', () => {
  expect(proxyFromPac('DIRECT')).toBe('')
  expect(proxyFromPac('PROXY 127.0.0.1:7890')).toBe('http://127.0.0.1:7890')
  expect(proxyFromPac('HTTPS proxy.example.com:443')).toBe('https://proxy.example.com:443')
  expect(proxyFromPac('SOCKS 127.0.0.1:1080')).toBe('socks5h://127.0.0.1:1080')
  expect(proxyFromPac('SOCKS5 127.0.0.1:1080')).toBe('socks5h://127.0.0.1:1080')
  expect(proxyFromPac('SOCKS4 127.0.0.1:1080')).toBe('socks4://127.0.0.1:1080')
  // 多个候选取第一个
  expect(proxyFromPac('PROXY a.example:8080; DIRECT')).toBe('http://a.example:8080')
  expect(proxyFromPac('DIRECT; PROXY a.example:8080')).toBe('')
  expect(proxyFromPac('PROXY [::1]:7890')).toBe('http://[::1]:7890')
  expect(proxyFromPac('')).toBe('')
  expect(proxyFromPac('QUIC a.example:443')).toBe('')
  expect(proxyFromPac('PROXY')).toBe('')
})

// =============================================================================
// toNetscapeCookies（download 7.6）
// =============================================================================

test('toNetscapeCookies writes Netscape lines for youtube.com cookies only', () => {
  const text = toNetscapeCookies([
    { name: 'PREF', value: 'f6=400', domain: '.youtube.com', hostOnly: false, path: '/', secure: true, httpOnly: false, expirationDate: 1893456000.7 },
    { name: 'SID', value: 'abc', domain: '.youtube.com', path: '/', secure: false, httpOnly: true, expirationDate: 1893456000 },
    { name: 'YSC', value: 'xyz', domain: 'www.youtube.com', hostOnly: true, path: '/', secure: true, httpOnly: true, session: true },
    { name: 'NID', value: 'g', domain: '.google.com', path: '/', secure: true, expirationDate: 1893456000 },
    { name: 'X', value: 'evil', domain: '.youtube.com.evil.example', path: '/' },
    { name: 'BAD', value: 'a\tb', domain: '.youtube.com', path: '/' },
  ])
  const lines = text.split('\n')
  expect(lines[0]).toBe('# Netscape HTTP Cookie File')
  expect(text.endsWith('\n')).toBe(true)
  const rows = lines.filter((l) => l && !(l.startsWith('# ') || l === '# Netscape HTTP Cookie File'))
  expect(rows).toEqual([
    ['.youtube.com', 'TRUE', '/', 'TRUE', '1893456000', 'PREF', 'f6=400'].join('\t'),
    ['#HttpOnly_.youtube.com', 'TRUE', '/', 'FALSE', '1893456000', 'SID', 'abc'].join('\t'),
    // hostOnly：域名前不加点、第二列 FALSE；会话 Cookie 的过期时间为 0
    ['#HttpOnly_www.youtube.com', 'FALSE', '/', 'TRUE', '0', 'YSC', 'xyz'].join('\t'),
  ])
  expect(text).not.toContain('google.com')
  expect(text).not.toContain('evil')
})

test('toNetscapeCookies adds the leading dot for domain cookies stored without it', () => {
  const text = toNetscapeCookies([{ name: 'A', value: '1', domain: 'youtube.com', hostOnly: false }])
  expect(text).toContain(['.youtube.com', 'TRUE', '/', 'FALSE', '0', 'A', '1'].join('\t'))
})

// =============================================================================
// summarizeFormats / probeSummary（download 5.1、7.3）
// =============================================================================

/** aqz-KE-bpKQ 的 yt-dlp -J 结果中挑出的格式（2026-12-17，字段原样保留） */
const REAL_FORMATS = [
  { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none', width: 320, height: 180, protocol: 'mhtml', abr: 0 },
  { format_id: '139', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5', filesize: 3871021, filesize_approx: 3870998, protocol: 'https', tbr: 48.792, abr: 48.792 },
  { format_id: '140-drc', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', filesize: 10271496, filesize_approx: 10271468, protocol: 'https', tbr: 129.481, abr: 129.481 },
  { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', filesize: 10271496, filesize_approx: 10271468, protocol: 'https', tbr: 129.481, abr: 129.481 },
  { format_id: '251', ext: 'webm', vcodec: 'none', acodec: 'opus', filesize: 10206682, filesize_approx: 10206605, protocol: 'https', tbr: 128.668, abr: 128.668 },
  { format_id: '258', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', filesize: 30767611, filesize_approx: 30767602, protocol: 'https', tbr: 387.853, abr: 387.853 },
  { format_id: '160', ext: 'mp4', vcodec: 'avc1.4D400C', acodec: 'none', width: 256, height: 144, filesize: 4541422, filesize_approx: 4541350, protocol: 'https', tbr: 57.253, abr: 0 },
  { format_id: '133', ext: 'mp4', vcodec: 'avc1.4D4015', acodec: 'none', width: 426, height: 240, filesize: 9826041, filesize_approx: 9826016, protocol: 'https', tbr: 123.877, abr: 0 },
  { format_id: '230', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'none', width: 640, height: 360, protocol: 'm3u8_native', tbr: 818.057, abr: 0 },
  { format_id: '134', ext: 'mp4', vcodec: 'avc1.4D401E', acodec: 'none', width: 640, height: 360, filesize: 19844234, filesize_approx: 19844227, protocol: 'https', tbr: 250.177, abr: 0 },
  { format_id: '18', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', width: 640, height: 360, filesize_approx: 30076497, protocol: 'https', tbr: 379.141 },
  { format_id: '135', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'none', width: 854, height: 480, filesize: 32178329, filesize_approx: 32178286, protocol: 'https', tbr: 405.673, abr: 0 },
  { format_id: '136', ext: 'mp4', vcodec: 'avc1.4D401F', acodec: 'none', width: 1280, height: 720, filesize: 94822632, filesize_approx: 94822562, protocol: 'https', tbr: 1195.432, abr: 0 },
  { format_id: '298', ext: 'mp4', vcodec: 'avc1.4D4020', acodec: 'none', width: 1280, height: 720, filesize: 159981757, filesize_approx: 159981703, protocol: 'https', tbr: 2016.896, abr: 0 },
  { format_id: '612', ext: 'mp4', vcodec: 'vp09.00.40.08', acodec: 'none', width: 1280, height: 720, protocol: 'm3u8_native', tbr: 3124.781, abr: 0 },
  { format_id: '299', ext: 'mp4', vcodec: 'avc1.64002A', acodec: 'none', width: 1920, height: 1080, filesize: 282209171, filesize_approx: 282209109, protocol: 'https', tbr: 3557.822, abr: 0 },
  { format_id: '303', ext: 'webm', vcodec: 'vp9', acodec: 'none', width: 1920, height: 1080, filesize: 260930709, filesize_approx: 260930683, protocol: 'https', tbr: 3289.564, abr: 0 },
  { format_id: '308', ext: 'webm', vcodec: 'vp9', acodec: 'none', width: 2560, height: 1440, filesize: 521880793, filesize_approx: 521880721, protocol: 'https', tbr: 6579.372, abr: 0 },
  { format_id: '400', ext: 'mp4', vcodec: 'av01.0.12M.08', acodec: 'none', width: 2560, height: 1440, filesize: 326069088, filesize_approx: 326069042, protocol: 'https', tbr: 4110.766, abr: 0 },
  { format_id: '315', ext: 'webm', vcodec: 'vp9', acodec: 'none', width: 3840, height: 2160, filesize: 1468852876, filesize_approx: 1468852843, protocol: 'https', tbr: 18517.889, abr: 0 },
  { format_id: '401', ext: 'mp4', vcodec: 'av01.0.13M.08', acodec: 'none', width: 3840, height: 2160, filesize: 701544095, filesize_approx: 701544044, protocol: 'https', tbr: 8844.395, abr: 0 },
]
const REAL_INFO = { id: ID, title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film', channel: 'Blender', duration: 635, live_status: 'not_live', formats: REAL_FORMATS }

/** 258：最好的 M4A 音频（yt-dlp 实际选的也是它） */
const AUDIO = 30767611

test('summarizeFormats on a real 4K landscape video', () => {
  const t = summarizeFormats(REAL_INFO)
  for (const q of ['best', '2160', '1440', '1080', '720', '480', '360', 'audio-m4a', 'audio-mp3'] as const) expect(t[q].available, q).toBe(true)
  // 1080：H.264 的 299 优先于 VP9 的 303
  expect(t['1080'].size).toBe(282209171 + AUDIO)
  // 480：135 + 258，和 yt-dlp 下载时 YTDC_INFO 的 filesize_approx 一致
  expect(t['480'].size).toBe(62945940)
  // 720：两条 H.264 里带宽高的 298（60fps）
  expect(t['720'].size).toBe(159981757 + AUDIO)
  // 360：选到的 18 自带音频，yt-dlp 不再合并音频（实测下载的 format_id 是 "18"）
  expect(t['360'].size).toBe(30076497)
  // 没有 H.264 时按带宽：VP9 的 315
  expect(t['2160'].size).toBe(1468852876 + AUDIO)
  expect(t.best.size).toBe(t['2160'].size)
  expect(t['audio-m4a'].size).toBe(AUDIO)
  expect(t['audio-mp3'].size).toBeUndefined()
})

test('probeSummary on the real probe', () => {
  const p = probeSummary(REAL_INFO)
  expect(p).toMatchObject({ ok: true, videoId: ID, title: REAL_INFO.title, channel: 'Blender', durationSec: 635, live: false, maxHeight: 2160 })
  expect(probeSummary({ ...REAL_INFO, channel: undefined, uploader: 'Blender Foundation' })?.channel).toBe('Blender Foundation')
  expect(probeSummary({ id: 'bad' })).toBeNull()
  expect(probeSummary(null)).toBeNull()
})

test('summarizeFormats: portrait Shorts use the short edge', () => {
  const t = summarizeFormats({
    formats: [
      { format_id: '137', vcodec: 'avc1.640028', acodec: 'none', width: 1080, height: 1920, filesize: 5000000 },
      { format_id: '136', vcodec: 'avc1.4d401f', acodec: 'none', width: 720, height: 1280, filesize: 3000000 },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', filesize: 400000, abr: 129 },
    ],
  })
  expect(t['2160'].available).toBe(false)
  expect(t['1440'].available).toBe(false)
  expect(t['1080']).toEqual({ available: true, size: 5400000 })
  expect(t['720']).toEqual({ available: true, size: 3400000 })
  expect(t['480'].available).toBe(false)
  expect(t.best.size).toBe(5400000)
  expect(probeSummary({ id: ID, formats: [{ vcodec: 'avc1', acodec: 'none', width: 1080, height: 1920 }] })?.maxHeight).toBe(1080)
})

test('summarizeFormats: a video that only has 360p and below', () => {
  const t = summarizeFormats({
    formats: [
      { format_id: '133', vcodec: 'avc1.4D4015', acodec: 'none', width: 426, height: 240, filesize: 1000 },
      { format_id: '134', vcodec: 'avc1.4D401E', acodec: 'none', width: 640, height: 360, filesize: 2000 },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', filesize: 500, abr: 129 },
    ],
  })
  expect(t['360']).toEqual({ available: true, size: 2500 })
  for (const q of ['2160', '1440', '1080', '720', '480'] as const) expect(t[q].available, q).toBe(false)
  expect(t.best).toEqual({ available: true, size: 2500 })
})

test('summarizeFormats: only 240p still makes 360p selectable (-S res:360 falls back)', () => {
  const t = summarizeFormats({ formats: [{ format_id: '133', vcodec: 'avc1', acodec: 'none', width: 426, height: 240, filesize: 1000 }] })
  expect(t['360']).toEqual({ available: true, size: 1000 })
  expect(t['480'].available).toBe(false)
  expect(t['audio-m4a'].available).toBe(false)
})

test('summarizeFormats: formats without size fields are available without a size', () => {
  const t = summarizeFormats({
    formats: [
      { format_id: '299', vcodec: 'avc1.64002A', acodec: 'none', width: 1920, height: 1080, protocol: 'm3u8_native' },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2' },
    ],
  })
  expect(t['1080']).toEqual({ available: true, size: undefined })
  expect(t['audio-m4a']).toEqual({ available: true, size: undefined })
})

test('summarizeFormats ignores junk and handles empty input', () => {
  const empty = summarizeFormats({ formats: [null, 'x', 3] })
  for (const q of Object.keys(empty) as (keyof typeof empty)[]) expect(empty[q].available, q).toBe(false)
  expect(summarizeFormats(undefined)['1080'].available).toBe(false)
  // 只有合并好的单文件、没有宽高字段：最高画质可用
  expect(summarizeFormats({ formats: [{ format_id: '18', vcodec: 'avc1', acodec: 'mp4a.40.2' }] }).best.available).toBe(true)
})

test('probeSummary marks live and upcoming streams', () => {
  expect(probeSummary({ ...REAL_INFO, live_status: 'is_live' })?.live).toBe(true)
  expect(probeSummary({ ...REAL_INFO, live_status: 'is_upcoming' })?.live).toBe(true)
  // 已结束的直播回放可以下载
  expect(probeSummary({ ...REAL_INFO, live_status: 'was_live' })?.live).toBe(false)
})

// =============================================================================
// parseRange（download 11.2）
// =============================================================================

test('parseRange handles every Range form', () => {
  expect(parseRange(null, 1000)).toEqual({ status: 200 })
  expect(parseRange(undefined, 1000)).toEqual({ status: 200 })
  expect(parseRange('', 1000)).toEqual({ status: 200 })
  expect(parseRange('bytes=0-99', 1000)).toEqual({ status: 206, start: 0, end: 99 })
  expect(parseRange('bytes=500-', 1000)).toEqual({ status: 206, start: 500, end: 999 })
  expect(parseRange('bytes=-100', 1000)).toEqual({ status: 206, start: 900, end: 999 })
  expect(parseRange('bytes=-5000', 1000)).toEqual({ status: 206, start: 0, end: 999 })
  // 终点超出文件大小时截到最后一个字节
  expect(parseRange('bytes=900-5000', 1000)).toEqual({ status: 206, start: 900, end: 999 })
  expect(parseRange('Bytes = 10 - 20', 1000)).toEqual({ status: 206, start: 10, end: 20 })
  // 起点超出文件大小：416
  expect(parseRange('bytes=1000-', 1000)).toEqual({ status: 416 })
  expect(parseRange('bytes=2000-3000', 1000)).toEqual({ status: 416 })
  expect(parseRange('bytes=-0', 1000)).toEqual({ status: 416 })
  // 多段 Range、格式错误：按整个文件返回 200
  expect(parseRange('bytes=0-1,5-6', 1000)).toEqual({ status: 200 })
  expect(parseRange('items=0-1', 1000)).toEqual({ status: 200 })
  expect(parseRange('bytes=abc', 1000)).toEqual({ status: 200 })
  expect(parseRange('bytes=-', 1000)).toEqual({ status: 200 })
  expect(parseRange('bytes=5-2', 1000)).toEqual({ status: 200 })
})

test('parseRange on an empty file', () => {
  expect(parseRange(null, 0)).toEqual({ status: 200 })
  expect(parseRange('bytes=0-', 0)).toEqual({ status: 416 })
  expect(parseRange('bytes=-10', 0)).toEqual({ status: 416 })
})

test('fileExt reads lowercase extensions from both path styles', () => {
  expect(fileExt('/Users/me/Downloads/a [x].MP4')).toBe('mp4')
  expect(fileExt('C:\\Users\\me\\Downloads\\song.m4a')).toBe('m4a')
  expect(fileExt('/a.b/noext')).toBe('')
  expect(fileExt('')).toBe('')
})

// =============================================================================
// 管理页：筛选、排序、画质标签（download 10.3）
// =============================================================================

type Item = { title: string; channel: string; kind: 'video' | 'audio'; createdAt: number; finishedAt?: number; lastPlayedAt?: number; fileSize?: number; durationSec: number }
const LIB: Item[] = [
  { title: 'Big Buck Bunny', channel: 'Blender', kind: 'video', createdAt: 100, finishedAt: 110, fileSize: 300, durationSec: 635 },
  { title: 'ａｐｐｌｅ 发布会', channel: 'Apple', kind: 'video', createdAt: 200, finishedAt: 210, lastPlayedAt: 500, fileSize: 900, durationSec: 3600 },
  { title: 'Lo-fi beats', channel: 'Chill Channel', kind: 'audio', createdAt: 300, finishedAt: 305, lastPlayedAt: 400, fileSize: 10, durationSec: 240 },
  { title: 'Cooking', channel: 'Kitchen', kind: 'video', createdAt: 50, durationSec: 60 },
]
const titles = (items: Item[]) => items.map((i) => i.title)

test('filterLibrary searches title and channel, ignoring case and full-width forms', () => {
  expect(titles(filterLibrary(LIB, { query: 'bunny' }))).toEqual(['Big Buck Bunny'])
  expect(titles(filterLibrary(LIB, { query: 'BLENDER' }))).toEqual(['Big Buck Bunny'])
  // 全角字母按 NFKC 规范化后能搜到，反过来也一样
  expect(titles(filterLibrary(LIB, { query: 'apple' }))).toEqual(['ａｐｐｌｅ 发布会'])
  expect(titles(filterLibrary(LIB, { query: 'ＢＵＮＮＹ' }))).toEqual(['Big Buck Bunny'])
  // 多个词都要命中
  expect(titles(filterLibrary(LIB, { query: 'chill beats' }))).toEqual(['Lo-fi beats'])
  expect(filterLibrary(LIB, { query: 'chill bunny' })).toEqual([])
  expect(filterLibrary(LIB, { query: '   ' })).toHaveLength(4)
  expect(filterLibrary(LIB, {})).toHaveLength(4)
})

test('filterLibrary filters by kind', () => {
  expect(titles(filterLibrary(LIB, { kind: 'audio' }))).toEqual(['Lo-fi beats'])
  expect(filterLibrary(LIB, { kind: 'video' })).toHaveLength(3)
  expect(filterLibrary(LIB, { kind: 'all' })).toHaveLength(4)
  expect(filterLibrary(LIB, { kind: 'video', query: 'beats' })).toEqual([])
})

test('sortLibrary supports every sort without mutating the input', () => {
  const before = titles(LIB)
  // 最近下载：finishedAt，没有时用 createdAt
  expect(titles(sortLibrary(LIB, 'recent'))).toEqual(['Lo-fi beats', 'ａｐｐｌｅ 发布会', 'Big Buck Bunny', 'Cooking'])
  // 最近播放：没播放过的排在后面，按下载时间
  expect(titles(sortLibrary(LIB, 'played'))).toEqual(['ａｐｐｌｅ 发布会', 'Lo-fi beats', 'Big Buck Bunny', 'Cooking'])
  // 按 localeCompare：全角的 ａｐｐｌｅ 和 apple 排在同一位置
  expect(titles(sortLibrary(LIB, 'title'))).toEqual(['ａｐｐｌｅ 发布会', 'Big Buck Bunny', 'Cooking', 'Lo-fi beats'])
  expect(titles(sortLibrary(LIB, 'size'))).toEqual(['ａｐｐｌｅ 发布会', 'Big Buck Bunny', 'Lo-fi beats', 'Cooking'])
  expect(titles(sortLibrary(LIB, 'duration'))).toEqual(['ａｐｐｌｅ 发布会', 'Big Buck Bunny', 'Lo-fi beats', 'Cooking'])
  expect(titles(LIB)).toEqual(before)
})

test('resolutionLabel uses the short edge; 4K and 8K', () => {
  expect(resolutionLabel(1920, 1080)).toBe('1080p')
  expect(resolutionLabel(1080, 1920)).toBe('1080p')
  expect(resolutionLabel(3840, 2160)).toBe('4K')
  expect(resolutionLabel(7680, 4320)).toBe('8K')
  expect(resolutionLabel(2560, 1440)).toBe('1440p')
  expect(resolutionLabel(854, 480)).toBe('480p')
  expect(resolutionLabel(256, 144)).toBe('144p')
  // 电影比例：短边不是整档，按最接近的一档
  expect(resolutionLabel(1920, 1036)).toBe('1080p')
  expect(resolutionLabel(3840, 1608)).toBe('1440p')
  expect(resolutionLabel()).toBe('')
})

test('qualityLabel for video and audio records', () => {
  expect(qualityLabel({ kind: 'video', quality: '1080', width: 1920, height: 1080 })).toBe('1080p')
  expect(qualityLabel({ kind: 'video', quality: '1080', width: 1080, height: 1920 })).toBe('1080p')
  expect(qualityLabel({ kind: 'video', quality: 'best', width: 3840, height: 2160 })).toBe('4K')
  expect(qualityLabel({ kind: 'audio', quality: 'audio-m4a' })).toBe('M4A')
  expect(qualityLabel({ kind: 'audio', quality: 'audio-mp3', width: 0, height: 0 })).toBe('MP3')
  // 还没有宽高（下载中）时按画质设置
  expect(qualityLabel({ kind: 'video', quality: '720' })).toBe('720p')
  expect(qualityLabel({ kind: 'video', quality: 'best' })).toBe('')
})

// =============================================================================
// 本地播放：续播与页面地址（download 11.3）
// =============================================================================

test('resumePosition only resumes between 10s and 10s before the end', () => {
  expect(resumePosition(undefined, 600)).toBe(0)
  expect(resumePosition(5, 600)).toBe(0)
  expect(resumePosition(10, 600)).toBe(10)
  expect(resumePosition(300, 600)).toBe(300)
  expect(resumePosition(590, 600)).toBe(590)
  expect(resumePosition(595, 600)).toBe(0)
  expect(resumePosition(Number.NaN, 600)).toBe(0)
  // 时长未知时不判断结尾
  expect(resumePosition(300, 0)).toBe(300)
})

test('resumePosition: a t parameter in the url wins', () => {
  expect(resumePosition(300, 600, 42)).toBe(42)
  expect(resumePosition(300, 600, 0)).toBe(0)
  expect(resumePosition(5, 600, 3)).toBe(3)
  expect(resumePosition(300, 600, 900)).toBe(600)
  expect(resumePosition(300, 600, -1)).toBe(300)
})

test('isWatched at 95%', () => {
  expect(isWatched(570, 600)).toBe(true)
  expect(isWatched(569, 600)).toBe(false)
  expect(isWatched(10, 0)).toBe(false)
})

const RID = '0123456789abcdef'

test('parseLocalPlayerUrl accepts only our local page with a valid record id', () => {
  expect(parseLocalPlayerUrl(`file:///Applications/YouTube%20Desktop.app/Contents/Resources/app.asar/resources/local-player.html?id=${RID}`)).toEqual({
    id: RID,
    t: undefined,
  })
  expect(parseLocalPlayerUrl(`file:///C:/Program%20Files/YouTube%20Desktop/resources/app.asar/resources/local-player.html?id=${RID}&t=42s`)).toEqual({
    id: RID,
    t: 42,
  })
  expect(parseLocalPlayerUrl(`file:///x/local-player.html?id=${RID}&t=bad`)).toEqual({ id: RID, t: undefined })
  expect(parseLocalPlayerUrl('file:///x/local-player.html?id=../../etc')).toBeNull()
  expect(parseLocalPlayerUrl('file:///x/local-player.html')).toBeNull()
  expect(parseLocalPlayerUrl(`file:///x/offline.html?id=${RID}`)).toBeNull()
  expect(parseLocalPlayerUrl(`file:///x/local-player.html.bak?id=${RID}`)).toBeNull()
  expect(parseLocalPlayerUrl(`https://www.youtube.com/local-player.html?id=${RID}`)).toBeNull()
  expect(parseLocalPlayerUrl('not a url')).toBeNull()
})

test('localPlayerQuery and parseStartTime round-trip', () => {
  expect(localPlayerQuery(RID)).toEqual({ id: RID })
  expect(localPlayerQuery(RID, 0)).toEqual({ id: RID })
  expect(localPlayerQuery(RID, 42.9)).toEqual({ id: RID, t: '42s' })
  expect(parseStartTime(localPlayerQuery(RID, 42.9).t)).toBe(42)
  expect(parseStartTime('12')).toBe(12)
  expect(parseStartTime(' 7s ')).toBe(7)
  expect(parseStartTime('1m')).toBeUndefined()
  expect(parseStartTime('-3')).toBeUndefined()
  expect(parseStartTime(null)).toBeUndefined()
  expect(parseStartTime('')).toBeUndefined()
})

// =============================================================================
// 下载记录（download 8）
// =============================================================================

function rec(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: RID, videoId: ID, title: 'T', channel: 'C', durationSec: 635, quality: '1080', state: 'done', tag: 1, kind: 'video', createdAt: 1000, filePath: '/d/T [x].mp4', ...over }
}

test('normalizeRecord keeps a valid record', () => {
  const r = normalizeRecord(rec({ width: 1920, height: 1080, fileSize: 123, finishedAt: 2000, positionSec: 42, watched: true, lastPlayedAt: 3000 }))
  expect(r).toEqual({
    id: RID,
    videoId: ID,
    title: 'T',
    channel: 'C',
    durationSec: 635,
    quality: '1080',
    state: 'done',
    tag: 1,
    kind: 'video',
    createdAt: 1000,
    filePath: '/d/T [x].mp4',
    width: 1920,
    height: 1080,
    fileSize: 123,
    finishedAt: 2000,
    positionSec: 42,
    watched: true,
    lastPlayedAt: 3000,
  })
})

test('normalizeRecord turns running into paused (client quit while downloading)', () => {
  expect(normalizeRecord(rec({ state: 'running', filePath: undefined }))?.state).toBe('paused')
  // 排队中的也不在启动后自动开始（download 5.3）
  expect(normalizeRecord(rec({ state: 'queued', filePath: undefined }))?.state).toBe('paused')
})

test('normalizeRecord rejects records with illegal key fields', () => {
  expect(normalizeRecord(null)).toBeNull()
  expect(normalizeRecord('x')).toBeNull()
  expect(normalizeRecord(rec({ id: 'nope' }))).toBeNull()
  expect(normalizeRecord(rec({ videoId: 'short' }))).toBeNull()
  expect(normalizeRecord(rec({ quality: '4320' }))).toBeNull()
  expect(normalizeRecord(rec({ state: 'exploded' }))).toBeNull()
  expect(normalizeRecord(rec({ createdAt: -1 }))).toBeNull()
  expect(normalizeRecord(rec({ createdAt: '1000' }))).toBeNull()
  // 已完成但没有文件路径
  expect(normalizeRecord(rec({ filePath: undefined }))).toBeNull()
  expect(normalizeRecord(rec({ filePath: '' }))).toBeNull()
})

test('normalizeRecord cleans up illegal optional fields', () => {
  const r = normalizeRecord(
    rec({
      state: 'failed',
      error: 'meteor',
      errorDetail: 'E'.repeat(1000),
      title: 't'.repeat(600),
      tag: 2.5,
      kind: 'audio',
      fileSize: -5,
      width: 'big',
      watched: 'yes',
      positionSec: Number.POSITIVE_INFINITY,
    }),
  )!
  expect(r.error).toBeUndefined()
  expect(r.errorDetail).toHaveLength(300)
  expect(r.title).toHaveLength(500)
  expect(r.tag).toBe(1)
  // kind 由画质决定，不信任存储里的值
  expect(r.kind).toBe('video')
  expect(r.fileSize).toBeUndefined()
  expect(r.width).toBeUndefined()
  expect(r.watched).toBeUndefined()
  expect(r.positionSec).toBeUndefined()
  expect(normalizeRecord(rec({ state: 'failed', error: 'bot-check' }))?.error).toBe('bot-check')
  expect(normalizeRecord(rec({ quality: 'audio-mp3' }))?.kind).toBe('audio')
  expect(normalizeRecord(rec({ tag: 3 }))?.tag).toBe(3)
  expect(normalizeRecord(rec({ tag: undefined }))?.tag).toBe(1)
})

test('parseDownloadsFile drops corrupt content and illegal / duplicate records', () => {
  expect(parseDownloadsFile(undefined)).toEqual({ records: [], dropped: 0 })
  expect(parseDownloadsFile(null)).toEqual({ records: [], dropped: 0 })
  expect(parseDownloadsFile('garbage')).toEqual({ records: [], dropped: 1 })
  expect(parseDownloadsFile({ version: 1, records: 'x' })).toEqual({ records: [], dropped: 1 })
  const other = '1111111111111111'
  const r = parseDownloadsFile({ version: 1, records: [rec(), rec({ id: 'bad' }), rec(), rec({ id: other, createdAt: 5000, state: 'queued', filePath: undefined })] })
  expect(r.dropped).toBe(2)
  // 新的在前
  expect(r.records.map((x) => x.id)).toEqual([other, RID])
})

test('pruneRecords keeps at most 50 failed / canceled records, dropping the oldest', () => {
  const hex = (n: number) => n.toString(16).padStart(16, '0')
  const list: DownloadRecord[] = []
  for (let i = 0; i < 60; i++) list.push(normalizeRecord(rec({ id: hex(i + 1), state: i % 2 ? 'failed' : 'canceled', createdAt: 1000 + i, filePath: undefined }))!)
  for (let i = 0; i < 3; i++) list.push(normalizeRecord(rec({ id: hex(100 + i), createdAt: 10 + i }))!)
  const out = pruneRecords(list)
  expect(out).toHaveLength(53)
  expect(out.filter((r) => r.state === 'done')).toHaveLength(3)
  const failed = out.filter((r) => r.state !== 'done')
  expect(failed).toHaveLength(50)
  // 最旧的 10 条（createdAt 1000~1009）被丢掉
  expect(Math.min(...failed.map((r) => r.createdAt))).toBe(1010)
  expect(out[0].createdAt).toBe(1059)
  expect(parseDownloadsFile({ records: list }).records).toHaveLength(53)
})

test('toTask removes the file path and tag', () => {
  const r = normalizeRecord(rec({ tag: 2 }))!
  const t = toTask(r, { fileExists: true, progress: 0.5 })
  expect('filePath' in t).toBe(false)
  expect('tag' in t).toBe(false)
  expect(t).toMatchObject({ id: RID, fileExists: true, progress: 0.5 })
})

test('task file marker identifies a task’s files by video id and tag', () => {
  expect(taskFileMarker(ID, 1)).toBe(`[${ID}].`)
  expect(taskFileMarker(ID, 2)).toBe(`[${ID}] (2).`)
  expect(isTaskFile(`Big Buck Bunny [${ID}].f135.mp4.part`, ID, 1)).toBe(true)
  expect(isTaskFile(`Big Buck Bunny [${ID}].jpg`, ID, 1)).toBe(true)
  expect(isTaskFile(`Big Buck Bunny [${ID}].mp4`, ID, 1)).toBe(true)
  // 再次下载的文件带序号，不会被第一次的任务当成自己的
  expect(isTaskFile(`Big Buck Bunny [${ID}] (2).mp4`, ID, 1)).toBe(false)
  expect(isTaskFile(`Big Buck Bunny [${ID}] (2).f258.m4a.part`, ID, 2)).toBe(true)
  expect(isTaskFile(`Big Buck Bunny [${ID}].mp4`, ID, 2)).toBe(false)
  expect(isTaskFile('Other [dQw4w9WgXcQ].mp4', ID, 1)).toBe(false)
})

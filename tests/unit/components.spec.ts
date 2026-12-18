import { expect, test } from '@playwright/test'
import {
  componentDownloadHints,
  ffmpegBuildsEntries,
  ffmpegSource,
  ffmpegVersionLabel,
  isComponentVersion,
  isSafeEntry,
  martinRiedlLatest,
  parseChecksums,
  parseCurrent,
  parseMartinRiedlLocation,
  parseYtdlpTag,
  ytdlpAsset,
  ytdlpFileUrl,
} from '../../src/shared/components'

const SHA = 'a'.repeat(64)

test('ytdlpAsset maps every supported platform to its onedir package (2026.12.12 entries)', () => {
  expect(ytdlpAsset('darwin', 'arm64')).toEqual({ asset: 'yt-dlp_macos.zip', entry: 'yt-dlp_macos' })
  expect(ytdlpAsset('darwin', 'x64')).toEqual({ asset: 'yt-dlp_macos.zip', entry: 'yt-dlp_macos' })
  expect(ytdlpAsset('win32', 'x64')).toEqual({ asset: 'yt-dlp_win.zip', entry: 'yt-dlp.exe' })
  expect(ytdlpAsset('win32', 'arm64')).toEqual({ asset: 'yt-dlp_win_arm64.zip', entry: 'yt-dlp_arm64.exe' })
  expect(ytdlpAsset('linux', 'x64')).toEqual({ asset: 'yt-dlp_linux.zip', entry: 'yt-dlp_linux' })
  expect(ytdlpAsset('linux', 'arm64')).toEqual({ asset: 'yt-dlp_linux_aarch64.zip', entry: 'yt-dlp_linux_aarch64' })
  expect(ytdlpAsset('linux', 'ia32')).toBeNull()
  expect(ytdlpAsset('freebsd', 'x64')).toBeNull()
})

test('parseYtdlpTag reads the version from the releases/latest redirect', () => {
  expect(parseYtdlpTag('https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12')).toBe('2026.12.12')
  // 相对地址按 github.com 解析
  expect(parseYtdlpTag('/yt-dlp/yt-dlp/releases/tag/2026.12.12')).toBe('2026.12.12')
  // 别的仓库、别的站点、不是 tag 页、版本号不能当目录名
  expect(parseYtdlpTag('https://github.com/evil/yt-dlp/releases/tag/2026.12.12')).toBeNull()
  expect(parseYtdlpTag('https://example.com/yt-dlp/yt-dlp/releases/tag/2026.12.12')).toBeNull()
  expect(parseYtdlpTag('http://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12')).toBeNull()
  expect(parseYtdlpTag('https://github.com/yt-dlp/yt-dlp/releases')).toBeNull()
  expect(parseYtdlpTag('https://github.com/yt-dlp/yt-dlp/releases/tag/..')).toBeNull()
  expect(parseYtdlpTag('https://github.com/yt-dlp/yt-dlp/releases/tag/a%2F..%2Fb')).toBeNull()
  expect(parseYtdlpTag('https://github.com/yt-dlp/yt-dlp/releases/tag/%E0%A4%A')).toBeNull()
  expect(ytdlpFileUrl('2026.12.12', 'SHA2-256SUMS')).toBe('https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/SHA2-256SUMS')
})

test('ffmpegSource uses martin-riedl on macOS / Linux and FFmpeg-Builds on Windows', () => {
  expect(ffmpegSource('darwin', 'arm64')).toEqual({ kind: 'martin-riedl', os: 'macos', arch: 'arm64' })
  expect(ffmpegSource('darwin', 'x64')).toEqual({ kind: 'martin-riedl', os: 'macos', arch: 'amd64' })
  expect(ffmpegSource('linux', 'x64')).toEqual({ kind: 'martin-riedl', os: 'linux', arch: 'amd64' })
  expect(ffmpegSource('linux', 'arm64')).toEqual({ kind: 'martin-riedl', os: 'linux', arch: 'arm64' })
  expect(ffmpegSource('win32', 'x64')).toEqual({ kind: 'ffmpeg-builds', asset: 'ffmpeg-master-latest-win64-gpl.zip', dir: 'ffmpeg-master-latest-win64-gpl' })
  expect(ffmpegSource('win32', 'arm64')).toEqual({ kind: 'ffmpeg-builds', asset: 'ffmpeg-master-latest-winarm64-gpl.zip', dir: 'ffmpeg-master-latest-winarm64-gpl' })
  expect(ffmpegSource('linux', 'ia32')).toBeNull()
  expect(ffmpegSource('aix', 'x64')).toBeNull()
})

test('parseMartinRiedlLocation accepts only the same site, platform and binary', () => {
  const src = { kind: 'martin-riedl', os: 'macos', arch: 'arm64' } as const
  expect(martinRiedlLatest(src, 'ffmpeg')).toBe('https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip')
  // 实测的重定向目标（2026-12-17）
  expect(parseMartinRiedlLocation('/download/macos/arm64/1795207104_9.1/ffmpeg.zip', src, 'ffmpeg')).toEqual({
    url: 'https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip',
    version: '9.1',
  })
  expect(parseMartinRiedlLocation('https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip', src, 'ffprobe')?.version).toBe('9.1')
  expect(parseMartinRiedlLocation('https://evil.example/download/macos/arm64/1_9.1/ffmpeg.zip', src, 'ffmpeg')).toBeNull()
  expect(parseMartinRiedlLocation('http://ffmpeg.martin-riedl.de/download/macos/arm64/1_9.1/ffmpeg.zip', src, 'ffmpeg')).toBeNull()
  expect(parseMartinRiedlLocation('/download/linux/arm64/1_9.1/ffmpeg.zip', src, 'ffmpeg')).toBeNull()
  expect(parseMartinRiedlLocation('/download/macos/arm64/1_9.1/ffprobe.zip', src, 'ffmpeg')).toBeNull()
  expect(parseMartinRiedlLocation('/download/macos/arm64/1_9.1/ffmpeg.zip?x=1', src, 'ffmpeg')).toBeNull()
  expect(parseMartinRiedlLocation('/download/macos/arm64/1_../ffmpeg.zip', src, 'ffmpeg')).toBeNull()
})

test('ffmpegBuildsEntries picks ffmpeg, ffprobe and the license out of the Windows package', () => {
  expect(ffmpegBuildsEntries({ kind: 'ffmpeg-builds', asset: 'ffmpeg-master-latest-win64-gpl.zip', dir: 'ffmpeg-master-latest-win64-gpl' })).toEqual({
    'ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe': 'ffmpeg.exe',
    'ffmpeg-master-latest-win64-gpl/bin/ffprobe.exe': 'ffprobe.exe',
    'ffmpeg-master-latest-win64-gpl/LICENSE.txt': 'LICENSE.txt',
  })
})

test('ffmpegVersionLabel reads release and development build versions', () => {
  expect(ffmpegVersionLabel('ffmpeg version 9.1 Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with Apple clang')).toBe('9.1')
  expect(ffmpegVersionLabel('ffmpeg version N-122345-g1a2b3c4d5e-20261216 Copyright (c) 2000-2026')).toBe('N-122345-g1a2b3c4d5e-20261216')
  expect(ffmpegVersionLabel('ffprobe version 9.1')).toBeNull()
  expect(ffmpegVersionLabel('ffmpeg version ../x Copyright')).toBeNull()
})

test('parseChecksums reads sha256sum files (SHA2-256SUMS, checksums.sha256, <file>.sha256)', () => {
  const sums = parseChecksums(
    [
      '29148ce37b511c90c7df1972b0c42746b20eef22dfc307224a1364ca3b5e1991  yt-dlp_macos.zip',
      `${'B'.repeat(64)} *yt-dlp_win.zip`,
      '',
      'not a checksum line',
      `${SHA}  ffmpeg-master-latest-win64-gpl.zip\r`,
    ].join('\n'),
  )
  expect(sums.get('yt-dlp_macos.zip')).toBe('29148ce37b511c90c7df1972b0c42746b20eef22dfc307224a1364ca3b5e1991')
  expect(sums.get('yt-dlp_win.zip')).toBe('b'.repeat(64))
  expect(sums.get('ffmpeg-master-latest-win64-gpl.zip')).toBe(SHA)
  expect(sums.size).toBe(3)
  // martin-riedl 的 <文件>.sha256 只有一行
  expect(parseChecksums('1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1  ffmpeg.zip\n').get('ffmpeg.zip')).toBe(
    '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1',
  )
})

test('isSafeEntry accepts only plain relative paths', () => {
  expect(isSafeEntry('yt-dlp_macos')).toBe(true)
  expect(isSafeEntry('bin/ffmpeg')).toBe(true)
  for (const bad of ['', '../yt-dlp', 'a/../b', '/usr/bin/x', 'C:/x', 'a\\b', 'a//b', './x', 42, null]) {
    expect(isSafeEntry(bad), String(bad)).toBe(false)
  }
})

test('isComponentVersion rejects names that are unsafe as directory names', () => {
  expect(isComponentVersion('2026.12.12')).toBe(true)
  expect(isComponentVersion('N-122345-g1a2b3c4d5e-20261216')).toBe(true)
  for (const bad of ['', '.', '..', '.hidden', 'a/b', 'a\\b', 'a b', 'x'.repeat(65), 1]) {
    expect(isComponentVersion(bad), String(bad)).toBe(false)
  }
})

test('parseCurrent keeps valid versions and the previous version', () => {
  expect(parseCurrent({ 'yt-dlp': '2026.12.12', ffmpeg: '9.1', previous: { 'yt-dlp': '2026.12.06' } })).toEqual({
    'yt-dlp': '2026.12.12',
    ffmpeg: '9.1',
    previous: { 'yt-dlp': '2026.12.06' },
  })
  expect(parseCurrent({ 'yt-dlp': '../x', ffmpeg: 9 })).toEqual({})
  expect(parseCurrent(null)).toEqual({})
  expect(parseCurrent('x')).toEqual({})
})

test('componentDownloadHints points at the upstream release pages and names the files to download by hand', () => {
  expect(componentDownloadHints('win32', 'x64')).toEqual([
    { name: 'yt-dlp', page: 'https://github.com/yt-dlp/yt-dlp/releases/latest', files: ['yt-dlp_win.zip'] },
    {
      name: 'ffmpeg',
      page: 'https://github.com/yt-dlp/FFmpeg-Builds/releases/tag/latest',
      files: ['ffmpeg-master-latest-win64-gpl.zip'],
    },
  ])
  expect(componentDownloadHints('win32', 'arm64')[1].files).toEqual(['ffmpeg-master-latest-winarm64-gpl.zip'])
  expect(componentDownloadHints('darwin', 'arm64')).toEqual([
    { name: 'yt-dlp', page: 'https://github.com/yt-dlp/yt-dlp/releases/latest', files: ['yt-dlp_macos.zip'] },
    { name: 'ffmpeg', page: 'https://ffmpeg.martin-riedl.de/', files: ['ffmpeg.zip', 'ffprobe.zip'] },
  ])
  expect(componentDownloadHints('linux', 'x64')[1]).toEqual({
    name: 'ffmpeg',
    page: 'https://ffmpeg.martin-riedl.de/',
    files: ['ffmpeg.zip', 'ffprobe.zip'],
  })
  expect(componentDownloadHints('freebsd', 'x64')).toEqual([])
})

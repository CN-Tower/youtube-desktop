import { isWatched, LOCAL_PLAYER_PAGE, parseStartTime, qualityLabel, resumePosition, type LocalOpenResult } from '../../shared/download'
import { languageDef } from '../../shared/i18n'
import { formatBytes, formatDownloadedAt } from '../download/format'
import { h, htmlClass, icon, iconButton, onReady, whenRoot } from '../shared/dom'
import { language, t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import { jsb } from '../shared/jsb'
import { watchTheme } from '../shared/theme'
import controlsCss from '../shared/css/controls.css?inline'
import localCss from '../shared/css/local-player.css?inline'
import playerCss from '../shared/css/player.css?inline'
import zoomTipCss from '../shared/css/zoom-tip.css?inline'
import { initZoom } from '../shared/zoom'
import { initZoomTip } from '../shared/zoom-tip'
import { startPlayerShell } from './shell'

/** 保存播放进度的间隔（download 11.3） */
const SAVE_INTERVAL = 5000
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

export function isLocalPlayerPage() {
  return location.protocol === 'file:' && location.pathname.endsWith(`/${LOCAL_PLAYER_PAGE}`)
}

/**
 * 本地播放页（specs/download-videos.md 11.3）：播放页 webContents 加载 resources/local-player.html?id=<记录 ID>，
 * preload 仍是 player.cjs。用 <video> 播放，文件通过 ytdc-media://play/<令牌> 读取，页面拿不到文件路径。
 * header、固定、小窗、悬浮窗、窗口模式切换都由 shell.ts 提供，和 YouTube 播放页一致。
 *
 * 页面是我们自己的本地文件，CSP 不允许任何脚本，所以内容直接放在 light DOM 里，不用 Shadow DOM：
 * 主进程读取续播进度（readResume）和等待布局（waitPlayerLayout）都要在主世界里查到 <video> 和 html 上的类名。
 */
export function startLocalPlayerPage() {
  const platform = jsb.platform
  const q = new URLSearchParams(location.search)
  const id = q.get('id') ?? ''
  const startAt = parseStartTime(q.get('t'))

  jsb.insertCSS(playerCss)
  jsb.insertCSS(localCss)
  jsb.insertCSS(zoomTipCss)
  jsb.insertCSS(platform.css)
  if (platform.hasWindowControls) jsb.insertCSS(controlsCss)
  htmlClass(platform.isMacUi ? 'ytdc-mac' : 'ytdc-win', true)
  htmlClass('ytdc-local-player', true)
  initZoom()
  initZoomTip()
  // 主题先按窗口创建时的主题，local:open 返回播放页主题后再改（download 11.3"主题"）
  whenRoot(() => {
    document.documentElement.toggleAttribute('dark', platform.theme === 'dark')
    document.documentElement.lang = languageDef(language()).hl
  })

  const video = h('video', {
    class: 'ytdc-local-video',
    controls: true,
    // 不显示下载、投放、画中画（客户端有自己的小窗）；保留倍速
    controlslist: 'nodownload noremoteplayback',
    disablepictureinpicture: true,
    playsinline: true,
    preload: 'metadata',
  })
  const message = h('div', { class: 'ytdc-local-msg', hidden: true })
  const replay = h('button', { class: 'ytdc-local-replay', type: 'button', hidden: true }, icon(ICONS.reload, 20), t('downloadReplay'))
  const stage = h('div', { class: 'ytdc-local-stage' }, video, message, replay)
  const infoTitle = h('div', { class: 'ytdc-local-title' })
  const infoMeta = h('div', { class: 'ytdc-local-meta' })
  const revealBtn = h('button', { class: 'ytdc-local-btn', type: 'button' }, t('downloadReveal'))
  const openBtn = h('button', { class: 'ytdc-local-btn', type: 'button' }, t('downloadsOpenWithSystem'))
  const info = h(
    'div',
    { class: 'ytdc-local-info' },
    h('div', { class: 'ytdc-local-text' }, infoTitle, infoMeta),
    h('div', { class: 'ytdc-local-actions' }, revealBtn, openBtn),
  )
  const root = h('div', { id: 'ytdc-local' }, stage, info)

  const send = (action: 'online' | 'reveal' | 'open-file' | 'remove') => jsb.send('local:action', { id, action })
  revealBtn.addEventListener('click', () => send('reveal'))
  openBtn.addEventListener('click', () => send('open-file'))
  replay.addEventListener('click', () => {
    replay.hidden = true
    video.currentTime = 0
    void video.play().catch(() => {})
  })

  /** 页面上的提示（文件不在了、无法播放），带一组按钮 */
  const showMessage = (text: string, actions: { label: string; fn: () => void }[]) => {
    message.replaceChildren(
      h('p', {}, text),
      h(
        'div',
        { class: 'ytdc-local-msg-actions' },
        ...actions.map((a) => {
          const b = h('button', { class: 'ytdc-local-btn', type: 'button' }, a.label)
          b.addEventListener('click', a.fn)
          return b
        }),
      ),
    )
    message.hidden = false
  }

  const online = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-online', title: t('downloadsWatchOnline'), path: ICONS.openInNew, size: 20 })
  online.addEventListener('click', (e) => {
    e.stopPropagation()
    send('online')
  })

  let duration = 0
  let ready = false
  const shell = startPlayerShell({
    video: () => video,
    fillTarget: () => stage,
    onKey: (e) => mediaKey(e),
    headerButtons: () => [online],
  })

  // ---- 播放进度（download 11.3）：每 5s、暂停、离开页面时保存；播放到 95% 以上记为看完，下次从头播放 ----
  let lastSaved = -1
  const save = (ended = false) => {
    if (!ready) return
    const sec = Math.floor(video.currentTime)
    if (!ended && sec === lastSaved) return
    lastSaved = sec
    jsb.send('local:position', { id, sec, ended: ended || isWatched(sec, duration) || undefined })
  }
  setInterval(() => {
    if (!video.paused) save()
  }, SAVE_INTERVAL)
  video.addEventListener('pause', () => save())
  window.addEventListener('pagehide', () => save())
  video.addEventListener('ended', () => {
    save(true)
    // 停在最后一帧，显示"重新播放"；一期不自动播放下一个
    replay.hidden = false
  })
  video.addEventListener('play', () => (replay.hidden = true))
  video.addEventListener('error', () => {
    if (!ready && !video.currentSrc) return
    showMessage(t('downloadCannotPlay'), [
      { label: t('downloadsOpenWithSystem'), fn: () => send('open-file') },
      { label: t('downloadReveal'), fn: () => send('reveal') },
    ])
  })

  // ---- 快捷键（download 11.3）：和 YouTube 播放页一致的常用键；客户端快捷键（S、Esc、A / B、G）由 shell 处理 ----
  function mediaKey(e: KeyboardEvent): boolean {
    if (!ready) return false
    const k = e.key
    const seek = (d: number) => (video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + d)))
    if (k === ' ' || k === 'k' || k === 'K') {
      if (video.paused) void video.play().catch(() => {})
      else video.pause()
    } else if (k === 'j' || k === 'J') seek(-10)
    else if (k === 'l' || k === 'L') seek(10)
    else if (k === 'ArrowLeft') seek(-5)
    else if (k === 'ArrowRight') seek(5)
    else if (k === 'ArrowUp') video.volume = Math.min(1, video.volume + 0.05)
    else if (k === 'ArrowDown') video.volume = Math.max(0, video.volume - 0.05)
    else if (k === 'm' || k === 'M') video.muted = !video.muted
    else if (k === 'f' || k === 'F') {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
      else void video.requestFullscreen().catch(() => {})
    } else if (/^[0-9]$/.test(k) && video.duration) video.currentTime = (video.duration * Number(k)) / 10
    else if (k === '<' || k === '>') {
      const i = SPEEDS.indexOf(video.playbackRate)
      const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 3 : i) + (k === '>' ? 1 : -1)))]
      video.playbackRate = next
    } else return false
    return true
  }

  const apply = (r: LocalOpenResult) => {
    if (!r.ok) {
      document.title = r.title || t('downloads')
      shell.setTitle(r.title ?? '')
      infoTitle.textContent = r.title ?? ''
      showMessage(t(r.error === 'missing' ? 'downloadFileMissing' : 'downloadRecordMissing'), [
        { label: t('downloadsWatchOnline'), fn: () => send('online') },
        { label: t('downloadRemove'), fn: () => send('remove') },
      ])
      return
    }
    document.documentElement.toggleAttribute('dark', r.theme === 'dark')
    duration = r.durationSec
    document.title = r.title
    shell.setTitle(r.title)
    infoTitle.textContent = r.title
    infoTitle.title = r.title
    const quality = qualityLabel(r)
    infoMeta.textContent = [r.channel, quality, formatBytes(r.fileSize), formatDownloadedAt(r.finishedAt)].filter(Boolean).join(' · ')
    root.classList.toggle('ytdc-local-audio', r.kind === 'audio')
    if (r.cover && r.kind === 'audio') video.poster = r.cover
    video.addEventListener(
      'loadedmetadata',
      () => {
        if (!duration && Number.isFinite(video.duration)) duration = video.duration
        const at = resumePosition(r.positionSec, duration, startAt)
        if (at > 0) video.currentTime = at
        // 音频没有画面，小窗按 16:9（download 11.3"视频宽高比"）
        if (!video.videoWidth) jsb.send('player:video-ratio', 16 / 9)
        ready = true
        void video.play().catch(() => {})
      },
      { once: true },
    )
    video.src = r.src
    // 系统媒体控制（macOS 的"正在播放"、耳机和键盘的媒体键）
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: r.title,
        artist: r.channel,
        artwork: r.cover ? [{ src: r.cover }] : [],
      })
    }
  }

  onReady(() => {
    document.body.append(root)
    // 页面主题变化时通知主进程更新播放视图的底色
    watchTheme(() => {})
    jsb
      .invoke('local:open', { id })
      .then(apply)
      .catch(() => apply({ ok: false, error: 'not-found' }))
  })
}

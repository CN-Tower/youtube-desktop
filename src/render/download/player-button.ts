import { watch } from 'vue'
import { iconButton } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import PlayerPopover from './PlayerPopover.vue'
import { createAnchoredPopover } from './popover'
import { attachProgressRing } from './progress-ring'
import { isActive, useTasks } from './store'

/** 下载按钮对应的视频：YouTube 播放页按当前地址；本地播放页是正在播放的下载记录（recordId） */
export interface DownloadButtonTarget {
  url: string
  videoId: string
  /** 本地播放页：正在播放的下载记录 */
  recordId?: string
}

/**
 * 播放页 header 的下载按钮（specs/2026-12-17-download-videos.md 9.1）：在固定、小窗、设置的左边，小窗和悬浮窗里不显示（header 整个隐藏）。
 * 点击弹出下载面板；当前视频有任务进行中时按钮上显示进度环。YouTube 播放页和本地播放页（已下载的视频）都用它。
 * target 为空时不显示（只有播放列表、没有 v 的地址；本地播放页还没读到记录）。
 */
export function createPlayerDownloadButton(opts: { title: () => string; target: () => DownloadButtonTarget | null }) {
  const button = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-download', title: t('download'), path: ICONS.download, size: 20 })
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')
  const ring = attachProgressRing(button)
  const tasks = useTasks()

  const popover = createAnchoredPopover({
    id: 'ytdc-download-popover',
    button,
    component: PlayerPopover,
    props: () => {
      const target = opts.target()!
      return { url: target.url, videoId: target.videoId, recordId: target.recordId, pageTitle: opts.title() }
    },
  })

  button.addEventListener('click', (e) => {
    e.stopPropagation()
    if (opts.target()) popover.toggle()
  })

  const update = () => {
    const target = opts.target()
    button.hidden = !target
    if (!target) popover.close()
    const task = target ? tasks.value.find((x) => x.videoId === target.videoId && isActive(x)) : undefined
    if (!task) return ring.set(null)
    ring.set(task.progress ?? 0, 0, task.state === 'running' && (task.progress === undefined || task.phase === 'extract'))
  }
  watch(tasks, update, { deep: false })
  // YouTube 页内切换视频（yt-navigate-finish）后按新地址判断
  document.addEventListener('yt-navigate-finish', () => {
    popover.close()
    update()
  })
  update()

  return {
    button,
    /** 小窗、悬浮窗里 header 隐藏，弹层一起收起 */
    close: () => popover.close(),
    /** target 变了（本地播放页读到了记录） */
    refresh: update,
  }
}

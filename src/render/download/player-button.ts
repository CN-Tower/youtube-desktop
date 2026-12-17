import { watch } from 'vue'
import { downloadTarget } from '../../shared/download'
import { iconButton } from '../shared/dom'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'
import type { ShowTip } from '../shared/zoom-tip'
import PlayerPopover from './PlayerPopover.vue'
import { createAnchoredPopover } from './popover'
import { attachProgressRing } from './progress-ring'
import { isActive, useTasks } from './store'

/**
 * 播放页 header 的下载按钮（specs/download-videos.md 9.1）：在固定、小窗、设置的左边，小窗和悬浮窗里不显示（header 整个隐藏）。
 * 点击弹出画质弹层；当前视频有任务进行中时按钮上显示进度环。
 * 只在能下载的视频页面上显示（/watch?v=、/shorts/、/live/；只有播放列表、没有 v 的地址不显示）。
 */
export function createPlayerDownloadButton(opts: { showTip: ShowTip; title: () => string }) {
  const button = iconButton({ cls: 'ytdc-ph-btn ytdc-ph-download', title: t('download'), path: ICONS.download, size: 20 })
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')
  const ring = attachProgressRing(button)
  const tasks = useTasks()

  const current = () => downloadTarget(location.href)
  const popover = createAnchoredPopover({
    id: 'ytdc-download-popover',
    button,
    component: PlayerPopover,
    props: () => {
      const target = current()!
      return {
        url: target.url,
        videoId: target.videoId,
        pageTitle: opts.title(),
        onStarted: () => opts.showTip(t('downloadStarted')),
      }
    },
  })

  button.addEventListener('click', (e) => {
    e.stopPropagation()
    if (current()) popover.toggle()
  })

  const update = () => {
    const target = current()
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
  }
}

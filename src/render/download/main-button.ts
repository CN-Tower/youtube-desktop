import { computed, watch } from 'vue'
import Bubble from './Bubble.vue'
import { createAnchoredPopover } from './popover'
import { attachProgressRing } from './progress-ring'
import { isActive, useTasks } from './store'

/**
 * 主界面 masthead 的下载按钮（specs/download-videos.md 9.2）：在主题按钮后面，有任务记录时才显示；
 * 有任务进行中时按钮上显示总进度环和进行中的数量。点击展开下载列表。
 * 管理页上按钮显示为按下状态，点击时滚动到页面顶部（10.3，onDownloadsPage 由管理页处理）。
 */
export function attachMainDownloadButton(button: HTMLButtonElement, opts: { onDownloadsPage: boolean; scrollTop(): void }) {
  const ring = attachProgressRing(button)
  const tasks = useTasks()
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-expanded', 'false')
  const popover = createAnchoredPopover({ id: 'ytdc-download-bubble', button, component: Bubble, props: () => ({}) })

  if (opts.onDownloadsPage) {
    button.classList.add('ytdc-pressed')
    button.setAttribute('aria-pressed', 'true')
  }
  button.addEventListener('click', () => {
    if (opts.onDownloadsPage) opts.scrollTop()
    else popover.toggle()
  })

  const running = computed(() => tasks.value.filter(isActive))
  const update = () => {
    button.hidden = !opts.onDownloadsPage && tasks.value.length === 0
    const list = running.value
    if (!list.length) return ring.set(null)
    // 总进度：按估计体积加权，没有体积的按 1 份算
    let total = 0
    let done = 0
    for (const x of list) {
      const w = x.bytesTotal || 1
      total += w
      done += w * (x.progress ?? 0)
    }
    const indeterminate = list.every((x) => x.state === 'running' && (x.progress === undefined || x.phase === 'extract'))
    ring.set(total ? done / total : 0, list.length, indeterminate)
  }
  watch(tasks, update)
  update()
}

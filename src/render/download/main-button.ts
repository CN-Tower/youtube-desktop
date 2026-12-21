import { computed, watch } from 'vue'
import { attachProgressRing } from './progress-ring'
import { isActive, useTasks } from './store'

/**
 * 主界面 masthead 的下载按钮（specs/2026-12-17-download-videos.md 9.2）：在主题按钮后面，一直显示，点击打开下载管理 modal
 * （点击由 masthead.ts 交给 index.ts）。有任务进行中时按钮上显示总进度环和进行中的数量。
 */
export function attachMainDownloadProgress(button: HTMLButtonElement) {
  const ring = attachProgressRing(button)
  const tasks = useTasks()
  const running = computed(() => tasks.value.filter(isActive))
  const update = () => {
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

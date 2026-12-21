import { ref, type Ref } from 'vue'
import type { ComponentsState } from '../../shared/components'
import type { DownloadTask } from '../../shared/download'
import { jsb } from '../shared/jsb'

/**
 * 下载任务和组件状态（specs/2026-12-17-download-videos.md 12）：同一个页面里的画质弹层、下载列表、管理页、header 按钮共用一份，
 * 页面加载时读一次，之后跟随主进程推送。
 */
const tasks = ref<DownloadTask[]>([])
const components = ref<ComponentsState | null>(null)
let tasksStarted = false
let componentsStarted = false

export function useTasks(): Ref<DownloadTask[]> {
  if (!tasksStarted) {
    tasksStarted = true
    jsb.on('download:tasks', (list) => (tasks.value = list))
    refreshTasks()
  }
  return tasks
}

/** 重新读一次任务列表（主进程会顺便确认文件是否还在） */
export function refreshTasks() {
  void jsb
    .invoke('download:list')
    .then((list) => (tasks.value = list))
    .catch(() => {})
}

export function useComponents(): Ref<ComponentsState | null> {
  if (!componentsStarted) {
    componentsStarted = true
    jsb.on('download:components-state', (s) => (components.value = s))
  }
  return components
}

/** 读组件状态：主进程在还没有清单时顺便拉一次清单，显示首次要下载的体积 */
export function refreshComponents() {
  useComponents()
  void jsb
    .invoke('download:components')
    .then((s) => (components.value = s))
    .catch(() => {})
}

/** 进行中（排队、下载中、已暂停）的任务 */
export function isActive(t: DownloadTask) {
  return t.state === 'queued' || t.state === 'running' || t.state === 'paused'
}

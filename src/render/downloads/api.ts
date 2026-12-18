import type { InjectionKey, Ref } from 'vue'

export interface DownloadsApi {
  close(): void
  isOpen(): boolean
  /** 打开时要定位的任务（at 让同一个 ID 重复打开时也能再定位一次） */
  focus: Ref<{ id: string; at: number } | null>
  /**
   * modal 里的按键处理（Esc、"/"、卡片上的 Enter / Delete）。打开期间所有按键在 window 的捕获阶段就被拦下，不交给 YouTube，
   * 也到不了 shadow root 里的监听，所以由捕获监听直接调用这里
   */
  setKeyHandler(fn: (e: KeyboardEvent) => void): void
}

export const DOWNLOADS_API: InjectionKey<DownloadsApi> = Symbol('ytdc-downloads-api')

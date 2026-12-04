import type { InjectionKey, Ref } from 'vue'
import type { Platform } from '../../../shared/ipc'

export type SettingsTab = 'window' | 'network' | 'about'

export interface ModalApi {
  close(): void
  platform: Platform
  /** 打开时要显示的分组（网络错误提示页直接打开"网络"） */
  requestedTab: Ref<SettingsTab | null>
}

export const MODAL_API: InjectionKey<ModalApi> = Symbol('ytdc-modal-api')

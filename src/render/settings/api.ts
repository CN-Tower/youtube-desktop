import type { InjectionKey, Ref } from 'vue'
import type { Platform, SettingsTab } from '../../shared/ipc'
import type { ProxyMode } from '../../shared/settings'

export type { SettingsTab }

export interface ModalApi {
  close(): void
  platform: Platform
  /** 打开时要显示的分组（网络错误提示页直接打开"网络"） */
  requestedTab: Ref<SettingsTab | null>
  /** 打开时要预设选中的代理模式（网络错误提示页的"打开网络设置"选中"自定义"） */
  requestedProxyMode: Ref<ProxyMode | null>
}

export const MODAL_API: InjectionKey<ModalApi> = Symbol('ytdc-modal-api')

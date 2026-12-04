import { translate, type Language, type MessageKey } from '../../shared/i18n'

export type { Language, MessageKey } from '../../shared/i18n'
import { jsb } from './jsb'

let current: Language | null = null

/** 本次页面加载使用的客户端语言（启动参数，切换后重启生效） */
export function language(): Language {
  return (current ??= jsb.platform.language)
}

/** 客户端 UI 文案：key 为英文 camelCase，词表见 src/shared/i18n/*.json */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return translate(language(), key, params)
}

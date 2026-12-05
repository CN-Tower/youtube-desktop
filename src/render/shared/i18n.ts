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

/** 带格式的句子：{name} 占位符替换成节点（如 <strong>、<code>），返回值直接传给 append */
export function tNodes(key: MessageKey, parts: Record<string, Node | string>): (Node | string)[] {
  return t(key)
    .split(/\{(\w+)\}/)
    .map((s, i) => (i % 2 ? (parts[s] ?? '') : s))
}

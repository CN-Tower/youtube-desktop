import en from './en.json' with { type: 'json' }
import zh from './zh.json' with { type: 'json' }
import zhTW from './zh-TW.json' with { type: 'json' }

/**
 * 客户端语言。新增语言：
 * 1. 在 LANGUAGES 里加一项（labelKey 指向该语言的显示名 key）；
 * 2. 在 i18n 目录下加一份 JSON 词表；
 * 3. 在 MESSAGES 里注册。
 */
export type Language = 'zh' | 'zh-TW' | 'en'

export type MessageKey = keyof typeof zh

export interface LanguageDef {
  id: Language
  /** 设置项里显示名对应的文案 key */
  labelKey: MessageKey
  /** 传给 session.setUserAgent 的 Accept-Language */
  accept: string
  /** YouTube PREF 的 hl 字段 */
  hl: string
}

export const LANGUAGES: LanguageDef[] = [
  { id: 'zh', labelKey: 'languageChinese', accept: 'zh-CN,zh;q=0.9,en;q=0.8', hl: 'zh-CN' },
  { id: 'zh-TW', labelKey: 'languageTraditionalChinese', accept: 'zh-TW,zh;q=0.9,en;q=0.8', hl: 'zh-TW' },
  { id: 'en', labelKey: 'languageEnglish', accept: 'en-US,en;q=0.9', hl: 'en' },
]

export const DEFAULT_LANGUAGE: Language = 'zh'

const MESSAGES: Record<Language, Record<MessageKey, string>> = {
  zh,
  'zh-TW': zhTW as Record<MessageKey, string>,
  en: en as Record<MessageKey, string>,
}

export function isLanguage(v: unknown): v is Language {
  return LANGUAGES.some((l) => l.id === v)
}

export function languageDef(id: Language): LanguageDef {
  return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]
}

/** 修改 PREF 里的 hl 字段（界面语言） */
export function prefValueWithLanguage(value: string, language: Language) {
  const hl = languageDef(language).hl
  return /(^|&)hl=/.test(value) ? value.replace(/(^|&)hl=[^&]*/, `$1hl=${hl}`) : `${value}${value ? '&' : ''}hl=${hl}`
}

/** 取文案：支持 {name} 占位符；词表缺少的 key 回退中文，再回退 key 本身 */
export function translate(lang: Language, key: MessageKey, params?: Record<string, string | number>): string {
  const table = MESSAGES[lang] ?? MESSAGES.zh
  const template = table[key] ?? MESSAGES.zh[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''))
}

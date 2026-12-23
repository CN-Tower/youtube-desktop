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

/**
 * 按系统首选语言列表（如 app.getPreferredSystemLanguages() 的 ['en-US', 'zh-Hans-CN']）选客户端语言：
 * 依次匹配，第一个支持的语言胜出；列表为空或都不支持时用中文。
 * 繁体：zh-Hant、zh-TW、zh-HK、zh-MO；其它 zh 一律简体。
 */
export function detectLanguage(locales: readonly string[]): Language {
  for (const raw of locales) {
    const parts = raw.trim().replace(/_/g, '-').toLowerCase().split('-')
    if (parts[0] === 'zh') {
      if (parts.includes('hant') || parts.some((p) => p === 'tw' || p === 'hk' || p === 'mo')) {
        return parts.includes('hans') ? 'zh' : 'zh-TW'
      }
      return 'zh'
    }
    if (parts[0] === 'en') return 'en'
  }
  return DEFAULT_LANGUAGE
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

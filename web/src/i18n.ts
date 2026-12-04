// 从 SourceGit 17 种语言的 Locales/*.axaml 提取的字典（动态加载，避免主包过大）。
import { createContext, useContext } from 'react'

export const LOCALE_CODES = [
  'ca_ES', 'de_DE', 'el_GR', 'en_US', 'es_ES', 'fr_FR', 'he_IL', 'id_ID', 'it_IT',
  'ja_JP', 'ko_KR', 'pt_BR', 'ru_RU', 'ta_IN', 'uk_UA', 'zh_CN', 'zh_TW',
] as const

export type LocaleCode = typeof LOCALE_CODES[number]

export const LOCALE_NAMES: Record<LocaleCode, string> = {
  ca_ES: 'Català', de_DE: 'Deutsch', el_GR: 'Ελληνικά', en_US: 'English',
  es_ES: 'Español', fr_FR: 'Français', he_IL: 'עברית', id_ID: 'Indonesia',
  it_IT: 'Italiano', ja_JP: '日本語', ko_KR: '한국어', pt_BR: 'Português (Brasil)',
  ru_RU: 'Русский', ta_IN: 'தமிழ்', uk_UA: 'Українська', zh_CN: '简体中文', zh_TW: '繁體中文',
}

const cache = new Map<string, Record<string, string>>()

export async function loadLocale(code: string): Promise<Record<string, string>> {
  const c = (LOCALE_CODES as readonly string[]).includes(code) ? code : 'zh_CN'
  if (cache.has(c)) return cache.get(c)!
  const dict = await import(`./locales/${c}.json`).then(m => m.default as Record<string, string>)
  cache.set(c, dict)
  return dict
}

/** 翻译函数：优先当前语言，回退 en_US，再回退 key 自身。 */
export function t(dict: Record<string, string>, fallback: Record<string, string>, key: string): string {
  return dict[key] ?? fallback[key] ?? key
}

export interface I18nContextValue {
  locale: string
  dict: Record<string, string>
  /** 翻译：传入原项目 Text.* key 与中文默认文案，存在翻译则返回译文 */
  tr: (key: string, defaultText: string) => string
}

export const I18nContext = createContext<I18nContextValue>({
  locale: 'zh_CN', dict: {}, tr: (_key, defaultText) => defaultText,
})

export function useI18n() { return useContext(I18nContext) }

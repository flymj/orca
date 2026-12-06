import {
  isPinyinDictionaryId,
  type BuiltinImePlan,
  type PinyinDictionaryConfig,
  type PinyinDictionaryId
} from '../../../../shared/builtin-ime/builtin-ime-contract'

export const PINYIN_DICTIONARY_STORAGE_KEY = 'orca.builtin-ime.pinyin-dictionary.v1'

export { isPinyinDictionaryId }

export function readPinyinDictionaryChoice(): PinyinDictionaryId | null {
  try {
    const raw = window.localStorage.getItem(PINYIN_DICTIONARY_STORAGE_KEY)
    return isPinyinDictionaryId(raw) ? raw : null
  } catch {
    return null
  }
}

export function writePinyinDictionaryChoice(id: PinyinDictionaryId): void {
  try {
    window.localStorage.setItem(PINYIN_DICTIONARY_STORAGE_KEY, id)
  } catch {
    // Best effort when storage is unavailable.
  }
}

export function resolvePinyinDictionary(
  plan: Pick<BuiltinImePlan, 'pinyinDictionaries' | 'pinyinDictionaryDefault'>,
  choice: PinyinDictionaryId | null = readPinyinDictionaryChoice()
): PinyinDictionaryConfig | null {
  const offered = plan.pinyinDictionaries
  return (
    (choice ? offered.find((entry) => entry.id === choice) : undefined) ??
    (plan.pinyinDictionaryDefault
      ? offered.find((entry) => entry.id === plan.pinyinDictionaryDefault)
      : undefined) ??
    offered[0] ??
    null
  )
}

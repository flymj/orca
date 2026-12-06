import type { BuiltinImePlan } from '../../../../shared/builtin-ime/builtin-ime-contract'

export const PINYIN_FUZZY_STORAGE_KEY = 'orca.builtin-ime.pinyin-fuzzy.v1'

export function readPinyinFuzzyChoice(): string[] | null {
  try {
    const raw = window.localStorage.getItem(PINYIN_FUZZY_STORAGE_KEY)
    if (raw === null) {
      return null
    }
    if (!raw.startsWith('[')) {
      return raw.trim() ? [raw.trim()] : null
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string') ? parsed : null
  } catch {
    return null
  }
}

const listeners = new Set<() => void>()

export function subscribePinyinFuzzy(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function writePinyinFuzzyChoice(value: string | string[]): void {
  try {
    window.localStorage.setItem(
      PINYIN_FUZZY_STORAGE_KEY,
      typeof value === 'string' ? value : JSON.stringify(value)
    )
  } catch {
    // Best effort: the choice still applies for this session.
  }
  for (const listener of Array.from(listeners)) {
    listener()
  }
}

export function resolvePinyinFuzzy(plan: Pick<BuiltinImePlan, 'pinyinFuzzyDefault'>): string[] {
  return readPinyinFuzzyChoice() ?? [...(plan.pinyinFuzzyDefault ?? [])]
}

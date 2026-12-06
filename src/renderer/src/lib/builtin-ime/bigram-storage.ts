export const PINYIN_BIGRAM_STORAGE_KEY = 'orca.builtin-ime.pinyin-bigram.v1'

export function readPinyinBigramEnabled(): boolean {
  try {
    return window.localStorage.getItem(PINYIN_BIGRAM_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

const listeners = new Set<() => void>()

export function subscribePinyinBigram(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function writePinyinBigramEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PINYIN_BIGRAM_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Best effort: the choice still applies for this session.
  }
  for (const listener of Array.from(listeners)) {
    listener()
  }
}

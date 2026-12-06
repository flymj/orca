import type { PinyinBigramConfig } from '../../../../shared/builtin-ime/builtin-ime-contract'
import { readPinyinBigramEnabled, subscribePinyinBigram } from '@/lib/builtin-ime/bigram-storage'
import type { WebImeController } from '@/lib/builtin-ime/controller'
import type { PinyinBigram } from '@/lib/builtin-ime/core/pinyin-bigram'
import type { PinyinDictionary } from '@/lib/builtin-ime/core/pinyin-dict'
import { SmartPinyinScheme } from '@/lib/builtin-ime/core/smart-pinyin'
import { resolvePinyinFuzzy, subscribePinyinFuzzy } from '@/lib/builtin-ime/fuzzy-storage'
import { loadBuiltinImePinyinBigram } from '@/lib/builtin-ime/ime-asset-client'
import {
  openPinyinLearning,
  readPinyinLearningEnabled,
  resolveLearningStorage,
  subscribePinyinLearning,
  type PinyinLearningBinding
} from '@/lib/builtin-ime/learning-storage'

const BIGRAM_ATTEMPTS = 2

export type SmartPinyinSession = {
  configure: (args: {
    fuzzyDefault: readonly string[]
    dictionaryIds: readonly string[]
    bigramSpec: PinyinBigramConfig | null
  }) => void
  install: (decoded: PinyinDictionary, id: string, isCurrent: () => boolean) => Promise<void>
  clearActiveScheme: () => void
  dispose: () => void
}

/** Manages SmartPinyinScheme lifecycle: fuzzy updates, IndexedDB learning, and background bigram loading. */
export function createSmartPinyinSession(controller: WebImeController): SmartPinyinSession {
  let cancelled = false
  let fuzzyDefault: readonly string[] = []
  let dictionaryIds: readonly string[] = []
  let bigramSpec: PinyinBigramConfig | null = null
  let dictionary: PinyinDictionary | null = null
  let dictionaryId: string | null = null
  let smartScheme: SmartPinyinScheme | null = null
  let learning: PinyinLearningBinding | null = null
  let bigram: PinyinBigram | null = null
  let bigramLoading = false
  let bigramFailures = 0
  let generation = 0

  const ensureBigram = async (): Promise<void> => {
    if (!bigramSpec || !readPinyinBigramEnabled() || bigram || bigramLoading) {
      return
    }
    if (bigramFailures >= BIGRAM_ATTEMPTS) {
      return
    }
    bigramLoading = true
    try {
      while (bigramFailures < BIGRAM_ATTEMPTS) {
        try {
          const decoded = await loadBuiltinImePinyinBigram(bigramSpec)
          if (cancelled) {
            return
          }
          bigram = decoded
          break
        } catch {
          if (cancelled) {
            return
          }
          bigramFailures += 1
        }
      }
    } finally {
      bigramLoading = false
    }
    if (
      bigram &&
      readPinyinBigramEnabled() &&
      dictionary &&
      dictionaryId &&
      smartScheme &&
      controller.hasScheme
    ) {
      await install(dictionary, dictionaryId, () => true)
    }
  }

  const install = async (
    decoded: PinyinDictionary,
    id: string,
    isCurrent: () => boolean
  ): Promise<void> => {
    const token = ++generation
    const stale = (): boolean => cancelled || token !== generation || !isCurrent()
    const previous = learning
    learning = null
    await previous?.dispose()
    let binding: PinyinLearningBinding | null = null
    if (readPinyinLearningEnabled()) {
      binding = await openPinyinLearning(id, resolveLearningStorage())
      if (stale()) {
        await binding.dispose()
        return
      }
    } else if (stale()) {
      return
    }
    learning = binding
    dictionary = decoded
    dictionaryId = id
    const scheme = new SmartPinyinScheme(decoded, {
      fuzzy: resolvePinyinFuzzy({ pinyinFuzzyDefault: fuzzyDefault }).join(','),
      ...(binding ? { learning: binding.store } : {}),
      ...(readPinyinBigramEnabled() && bigram ? { bigram } : {})
    })
    smartScheme = scheme
    controller.setScheme(scheme)
    void ensureBigram()
  }

  const unsubscribeFuzzy = subscribePinyinFuzzy(() => {
    if (!smartScheme) {
      return
    }
    smartScheme.setFuzzyRules(resolvePinyinFuzzy({ pinyinFuzzyDefault: fuzzyDefault }).join(','))
    controller.refresh()
  })

  const unsubscribeBigram = subscribePinyinBigram(() => {
    if (!dictionary || !dictionaryId || !smartScheme || !controller.hasScheme) {
      return
    }
    if (!readPinyinBigramEnabled() || bigram) {
      void install(dictionary, dictionaryId, () => true)
    } else {
      void ensureBigram()
    }
  })

  const unsubscribeLearning = subscribePinyinLearning((event) => {
    if (event.type === 'enabled') {
      if (dictionary && dictionaryId && smartScheme && controller.hasScheme) {
        void install(dictionary, dictionaryId, () => true)
      }
      return
    }
    const open = learning
    const storage = resolveLearningStorage()
    void (async () => {
      await open?.clear()
      if (storage) {
        for (const id of dictionaryIds) {
          await storage.clear(id).catch(() => {})
        }
      }
      controller.refresh()
    })()
  })

  return {
    configure(args) {
      fuzzyDefault = args.fuzzyDefault
      dictionaryIds = args.dictionaryIds
      bigramSpec = args.bigramSpec
    },
    install,
    clearActiveScheme() {
      smartScheme = null
    },
    dispose() {
      cancelled = true
      generation += 1
      unsubscribeFuzzy()
      unsubscribeBigram()
      unsubscribeLearning()
      const open = learning
      learning = null
      void open?.dispose()
    }
  }
}

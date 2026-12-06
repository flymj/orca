import { useCallback, useEffect, useRef, useState } from 'react'
import {
  builtinImePlan,
  type BuiltinImePlan,
  type BuiltinImeSchemeConfig,
  type PinyinDictionaryConfig
} from '../../../../shared/builtin-ime/builtin-ime-contract'
import { WebImeAdapter } from '@/lib/builtin-ime/adapter'
import { WebImeController, type WebImeSnapshot } from '@/lib/builtin-ime/controller'
import type { PinyinDictionary } from '@/lib/builtin-ime/core/pinyin-dict'
import { resolvePinyinDictionary } from '@/lib/builtin-ime/dictionary-storage'
import {
  resolveBuiltinImeEnabled,
  subscribeBuiltinImePreference
} from '@/lib/builtin-ime/enabled-storage'
import {
  fetchBuiltinImeConfig,
  loadBuiltinImeIndexScheme,
  loadBuiltinImePinyinDictionary
} from '@/lib/builtin-ime/ime-asset-client'
import { defaultTextInserter } from '@/lib/builtin-ime/insert-text'
import { readWebImeMode, writeWebImeMode } from '@/lib/builtin-ime/mode-storage'
import { isSlashCommandContext } from '@/lib/builtin-ime/slash-policy'
import { createSmartPinyinSession, type SmartPinyinSession } from './smart-pinyin-session'

const DICTIONARY_ATTEMPTS = 3

export type BuiltinImeRuntimeState = {
  enabled: boolean
  schemes: readonly BuiltinImeSchemeConfig[]
  snapshot: WebImeSnapshot | null
  controllerRef: React.RefObject<WebImeController | null>
  selectCandidate: (index: number) => string | undefined
  movePage: (direction: -1 | 1) => void
}

export function useBuiltinImeRuntime(): BuiltinImeRuntimeState {
  const [snapshot, setSnapshot] = useState<WebImeSnapshot | null>(null)
  const [schemes, setSchemes] = useState<readonly BuiltinImeSchemeConfig[]>([])
  const [indexAttempt, setIndexAttempt] = useState(0)
  const [dictionary, setDictionary] = useState<PinyinDictionaryConfig | null>(null)
  const [dictionaryAttempt, setDictionaryAttempt] = useState(0)
  const [enabled, setEnabled] = useState(false)

  const controllerRef = useRef<WebImeController | null>(null)
  const dictionaryRef = useRef<PinyinDictionary | null>(null)
  const smartSessionRef = useRef<SmartPinyinSession | null>(null)

  useEffect(() => {
    let cancelled = false
    let armed = false
    let attached = false
    let plan: BuiltinImePlan | null = null
    let savedMode = ''

    const controller = new WebImeController({
      onChange: (next) => {
        if (cancelled) {
          return
        }
        setSnapshot(next)
        if (!armed) {
          return
        }
        const mode = JSON.stringify(controller.mode)
        if (mode !== savedMode) {
          savedMode = mode
          writeWebImeMode(controller.mode)
        }
      },
      shouldStartComposition: (text, caret) => !isSlashCommandContext(text, caret)
    })
    controllerRef.current = controller
    const smartSession = createSmartPinyinSession(controller)
    smartSessionRef.current = smartSession
    const adapter = new WebImeAdapter(document, controller, defaultTextInserter)

    const wanted = (): boolean =>
      plan
        ? plan.schemes.length > 0 &&
          resolveBuiltinImeEnabled({ platformDecided: plan.platformDecided })
        : false

    const apply = (): void => {
      if (cancelled) {
        return
      }
      const want = wanted()
      if (want && !attached) {
        adapter.attach()
        attached = true
      } else if (!want && attached) {
        adapter.detach()
        attached = false
      }
      if (want && plan && !armed) {
        controller.arm(
          plan.schemes.map((scheme) => scheme.id),
          plan.startActive,
          readWebImeMode()
        )
        armed = true
        savedMode = JSON.stringify(controller.mode)
      } else if (!want && (armed || controller.isActive)) {
        armed = false
        controller.disarm()
      }
      setEnabled(want)
    }

    void fetchBuiltinImeConfig()
      .then((config) => {
        if (cancelled) {
          return
        }
        plan = builtinImePlan(config)
        setSchemes(plan.schemes)
        setDictionary(resolvePinyinDictionary(plan))
        smartSession.configure({
          fuzzyDefault: plan.pinyinFuzzyDefault,
          dictionaryIds: plan.pinyinDictionaries.map((entry) => entry.id),
          bigramSpec: plan.pinyinBigram
        })
        apply()
      })
      .catch(() => {})

    const unsubscribePreference = subscribeBuiltinImePreference(apply)

    return () => {
      cancelled = true
      unsubscribePreference()
      smartSession.dispose()
      smartSessionRef.current = null
      adapter.detach()
      controllerRef.current = null
    }
  }, [])

  useEffect(() => {
    setIndexAttempt(0)
  }, [snapshot?.scheme])

  useEffect(() => {
    const controller = controllerRef.current
    const schemeId = snapshot?.scheme
    const spec = schemes.find((scheme) => scheme.id === schemeId)
    if (!schemeId || !spec || !controller || controller.hasScheme) {
      return
    }
    let cancelled = false
    const smartSession = smartSessionRef.current
    if (
      schemeId === 'pinyin' &&
      dictionary &&
      smartSession &&
      dictionaryAttempt < DICTIONARY_ATTEMPTS
    ) {
      const cached = dictionaryRef.current
      if (cached) {
        void smartSession.install(cached, dictionary.id, () => !cancelled)
        return () => {
          cancelled = true
        }
      }
      void loadBuiltinImePinyinDictionary(dictionary)
        .then((decoded) => {
          if (cancelled) {
            return
          }
          dictionaryRef.current = decoded
          return smartSession.install(decoded, dictionary.id, () => !cancelled)
        })
        .catch(() => {
          if (!cancelled) {
            setDictionaryAttempt((attempt) => attempt + 1)
          }
        })
      return () => {
        cancelled = true
      }
    }
    if (indexAttempt >= 3) {
      return
    }
    void loadBuiltinImeIndexScheme(schemeId, spec.index_sha256)
      .then((scheme) => {
        if (cancelled) {
          return
        }
        if (schemeId !== 'pinyin') {
          smartSession?.clearActiveScheme()
        }
        controller.setScheme(scheme)
      })
      .catch(() => {
        if (!cancelled) {
          setIndexAttempt((attempt) => attempt + 1)
        }
      })
    return () => {
      cancelled = true
    }
  }, [snapshot?.scheme, schemes, indexAttempt, dictionary, dictionaryAttempt])

  const selectCandidate = useCallback(
    (index: number) => controllerRef.current?.selectCandidate(index),
    []
  )
  const movePage = useCallback(
    (direction: -1 | 1) => controllerRef.current?.movePage(direction),
    []
  )

  return { enabled, schemes, snapshot, controllerRef, selectCandidate, movePage }
}

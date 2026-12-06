import type { BuiltinImeSchemeId } from '../../../../shared/builtin-ime/builtin-ime-contract'
import type { ImeScheme } from './core/types'
import type { WebImeKey } from './controller-chords'

export type WebImeContext = {
  text: string
  caret: number
  compositionAllowed?: boolean
}

export type WebImeKeyResult = { handled: boolean; commit?: string }

export type WebImeSnapshot = {
  active: boolean
  latin: boolean
  scheme: BuiltinImeSchemeId | null
  composing: boolean
  preedit: string
  segmentedPreedit: string
  committedText: string
  candidates: readonly string[]
  activeIndex: number
  pageIndex: number
  hasPreviousPage: boolean
  hasNextPage: boolean
  fuzzyRules: readonly string[]
  learning: { enabled: boolean; size: number }
  bigram: boolean
}

function learningOf(scheme: ImeScheme | null): { enabled: boolean; size: number } {
  const store = (scheme as { learning?: { size: number } | null } | null)?.learning
  return store ? { enabled: true, size: store.size } : { enabled: false, size: 0 }
}

export function buildWebImeSnapshot(
  active: boolean,
  latin: boolean,
  schemeId: BuiltinImeSchemeId | null,
  scheme: ImeScheme | null
): WebImeSnapshot {
  const composing = scheme?.isComposing() ?? false
  return {
    active,
    latin: active && latin,
    scheme: active ? schemeId : null,
    composing,
    preedit: scheme?.preedit ?? '',
    segmentedPreedit: composing && scheme ? (scheme.segmentedPreedit ?? scheme.preedit) : '',
    committedText: composing && scheme ? (scheme.committedText ?? '') : '',
    candidates: scheme?.candidates() ?? [],
    activeIndex: scheme?.activeIndex ?? 0,
    pageIndex: scheme?.pageIndex ?? 0,
    hasPreviousPage: scheme?.hasPreviousPage?.() ?? false,
    hasNextPage: scheme?.hasNextPage?.() ?? false,
    fuzzyRules: (scheme as { fuzzyRules?: readonly string[] } | null)?.fuzzyRules ?? [],
    learning: learningOf(scheme),
    bigram: Boolean((scheme as { bigram?: unknown } | null)?.bigram)
  }
}

export function feedSchemeKey(
  key: WebImeKey,
  scheme: ImeScheme,
  context: WebImeContext,
  shouldStartComposition: ((text: string, caret: number) => boolean) | undefined,
  onChange: () => void
): WebImeKeyResult {
  if (scheme.isComposing()) {
    if (key.key === 'Enter' && scheme.commitRaw) {
      const commit = scheme.commitRaw() ?? undefined
      onChange()
      return { handled: true, commit }
    }
    if (key.key === ' ' || key.key === 'Enter') {
      if (scheme.candidates().length === 0) {
        scheme.reset()
        onChange()
        return { handled: false }
      }
      const commit = scheme.select() ?? undefined
      onChange()
      return { handled: true, commit }
    }
    if (/^[1-9]$/.test(key.key)) {
      const commit = scheme.select(Number(key.key) - 1) ?? undefined
      onChange()
      return { handled: true, commit }
    }
    if (key.key === 'Backspace') {
      const handled = scheme.backspace()
      if (handled) {
        onChange()
      }
      return { handled }
    }
    if (key.key === 'Escape') {
      scheme.reset()
      onChange()
      return { handled: true }
    }
    if (key.key === 'ArrowLeft' || key.key === 'ArrowRight') {
      scheme.move(key.key === 'ArrowLeft' ? -1 : 1)
      onChange()
      return { handled: true }
    }
    if (key.key.length === 1) {
      if (scheme.accepts(key.key)) {
        const commit = scheme.press(key.key) ?? undefined
        onChange()
        return { handled: true, commit }
      }
      scheme.reset()
      onChange()
      return { handled: false }
    }
    return { handled: false }
  }
  if (key.key.length === 1 && scheme.accepts(key.key)) {
    if (shouldStartComposition && !shouldStartComposition(context.text, context.caret)) {
      return { handled: false }
    }
    const commit = scheme.press(key.key) ?? undefined
    onChange()
    return { handled: true, commit }
  }
  return { handled: false }
}

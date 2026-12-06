import type { BuiltinImeSchemeId } from '../../../../shared/builtin-ime/builtin-ime-contract'

export type WebImeMode = {
  scheme: BuiltinImeSchemeId | null
  latin: boolean
}

export const WEB_IME_MODE_STORAGE_KEY = 'orca.builtin-ime.mode.v1'

export function parseWebImeMode(raw: string | null): WebImeMode | null {
  if (!raw) {
    return null
  }
  try {
    const value = JSON.parse(raw) as { scheme?: unknown; latin?: unknown }
    const scheme =
      value.scheme === 'pinyin' || value.scheme === 'wubi86'
        ? value.scheme
        : value.scheme === null
          ? null
          : undefined
    if (scheme === undefined || typeof value.latin !== 'boolean') {
      return null
    }
    return { scheme, latin: scheme !== null && value.latin }
  } catch {
    return null
  }
}

export function readWebImeMode(): WebImeMode | null {
  try {
    return parseWebImeMode(window.localStorage.getItem(WEB_IME_MODE_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeWebImeMode(mode: WebImeMode): void {
  try {
    window.localStorage.setItem(WEB_IME_MODE_STORAGE_KEY, JSON.stringify(mode))
  } catch {
    // Best effort when storage is unavailable.
  }
}

export type BuiltinImePreference = 'auto' | 'on' | 'off'

export const BUILTIN_IME_PREFERENCE_STORAGE_KEY = 'orca.builtin-ime.enabled.v1'

export type ImePlatformSource = {
  userAgentData?: { platform?: string }
  platform?: string
  userAgent?: string
}

/**
 * Operating systems with a reliable system IME (macOS, Windows, mobile, ChromeOS) default off;
 * Linux, X11/BSD, and unidentifiable environments default on.
 */
export function builtinImePlatformDefault(
  source: ImePlatformSource | undefined = defaultSource()
): boolean {
  const userAgent = source?.userAgent ?? ''
  const fromUserAgent = (): boolean => {
    if (/\bAndroid\b/.test(userAgent) || /\bCrOS\b/.test(userAgent)) {
      return false
    }
    if (/\b(Macintosh|Mac OS X|iPhone|iPad|iPod)\b/.test(userAgent)) {
      return false
    }
    if (/\bWindows NT\b/.test(userAgent)) {
      return false
    }
    return true
  }

  const uaDataPlatform = source?.userAgentData?.platform?.trim().toLowerCase()
  if (uaDataPlatform) {
    if (['macos', 'ios', 'windows', 'android', 'chrome os', 'chromeos'].includes(uaDataPlatform)) {
      return false
    }
    if (uaDataPlatform === 'linux') {
      return true
    }
  }

  const platform = source?.platform?.trim() ?? ''
  if (platform.startsWith('Mac') || ['iPhone', 'iPad', 'iPod'].includes(platform)) {
    return false
  }
  if (platform.startsWith('Win')) {
    return false
  }
  return fromUserAgent()
}

function defaultSource(): ImePlatformSource | undefined {
  try {
    return typeof navigator === 'undefined'
      ? undefined
      : (navigator as unknown as ImePlatformSource)
  } catch {
    return undefined
  }
}

export function parseBuiltinImePreference(raw: string | null): BuiltinImePreference {
  return raw === 'on' || raw === 'off' ? raw : 'auto'
}

export function readBuiltinImePreference(): BuiltinImePreference {
  try {
    return parseBuiltinImePreference(
      window.localStorage.getItem(BUILTIN_IME_PREFERENCE_STORAGE_KEY)
    )
  } catch {
    return 'auto'
  }
}

const listeners = new Set<() => void>()

export function subscribeBuiltinImePreference(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function writeBuiltinImePreference(preference: BuiltinImePreference): void {
  try {
    if (preference === 'auto') {
      window.localStorage.removeItem(BUILTIN_IME_PREFERENCE_STORAGE_KEY)
    } else {
      window.localStorage.setItem(BUILTIN_IME_PREFERENCE_STORAGE_KEY, preference)
    }
  } catch {
    // Best effort: the choice still applies for this session.
  }
  for (const listener of Array.from(listeners)) {
    listener()
  }
}

export function resolveBuiltinImeEnabled(options: {
  platformDecided: boolean
  preference?: BuiltinImePreference
  platform?: ImePlatformSource
}): boolean {
  if (!options.platformDecided) {
    return true
  }
  const preference = options.preference ?? readBuiltinImePreference()
  if (preference === 'on') {
    return true
  }
  if (preference === 'off') {
    return false
  }
  return builtinImePlatformDefault(options.platform ?? defaultSource())
}

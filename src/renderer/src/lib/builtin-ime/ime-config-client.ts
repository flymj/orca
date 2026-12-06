import type {
  BuiltinImeApi,
  BuiltinImeAppConfig
} from '../../../../shared/builtin-ime/builtin-ime-contract'

export function getBuiltinImeHostApi(): BuiltinImeApi | null {
  const api = typeof window !== 'undefined' ? window.api?.builtinIme : undefined
  if (!api || typeof api.getConfig !== 'function') {
    return null
  }
  return api
}

export async function fetchBuiltinImeConfig(): Promise<BuiltinImeAppConfig | null> {
  const api = getBuiltinImeHostApi()
  if (!api) {
    return null
  }
  const config = await api.getConfig()
  return config && typeof config === 'object' && 'builtin_ime' in config ? config : null
}

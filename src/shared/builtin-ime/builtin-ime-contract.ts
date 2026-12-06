export const BUILTIN_IME_CONFIG_SCHEMA = 'orca.builtin-ime.v1'

export const WUBI_INDEX_SHA256 = '8e413135247c59c4d2725856cda4837fd5f148f7e5c7611815fac2ec70533885'
export const PINYIN_INDEX_SHA256 =
  'ef6dc7badce4c847fc0a6aab3f669c0d345ea281a8c328b7b392f7696fe4589b'

export type BuiltinImeSchemeId = 'pinyin' | 'wubi86'
export type BuiltinImeMode = 'off' | 'on' | 'wubi86' | 'pinyin'
export type PinyinDictionaryId = 'rime-ice' | 'rime-pinyin-simp'

export const DEFAULT_PINYIN_DICTIONARY: PinyinDictionaryId = 'rime-ice'
export const PINYIN_DICTIONARY_IDS: readonly PinyinDictionaryId[] = ['rime-ice', 'rime-pinyin-simp']

export const PINYIN_DICTIONARIES: Record<
  PinyinDictionaryId,
  { sha256: string; bytes: number; license: string; relativePath: string }
> = {
  'rime-ice': {
    sha256: 'a7742bf4d7b2033c93f5d052dabf09fd069939b042ba7cabb1b97af30a04aef6',
    bytes: 28189384,
    license: 'GPL-3.0-only',
    relativePath: 'pinyin-ice/pinyin.dict'
  },
  'rime-pinyin-simp': {
    sha256: '8f123aad877c25087ab824d861fffdaa5790dadf60037c50b595b91eb18e2022',
    bytes: 1452496,
    license: 'Apache-2.0',
    relativePath: 'pinyin/pinyin.dict'
  }
}

export const PINYIN_BIGRAM = {
  sha256: '3a9cfb9e46f7b61651ac72b9c9acd25ca7f4d6e76b4210415eed299401d3032c',
  bytes: 19308796,
  relativePath: 'pinyin-bigram/pinyin-bigram.bin'
} as const

export const BUILTIN_IME_SCHEME_ASSETS: Record<
  BuiltinImeSchemeId,
  { sha256: string; relativePath: string }
> = {
  pinyin: {
    sha256: PINYIN_INDEX_SHA256,
    relativePath: 'pinyin/pinyin.index'
  },
  wubi86: {
    sha256: WUBI_INDEX_SHA256,
    relativePath: 'wubi/wubi86.index'
  }
}

export type BuiltinImeSchemeConfig = {
  id: BuiltinImeSchemeId
  index_sha256: string
}

export type PinyinDictionaryConfig = {
  id: PinyinDictionaryId
  sha256: string
  bytes: number
}

export type PinyinBigramConfig = {
  sha256: string
  bytes: number
}

export type BuiltinImeConfig =
  | { mode: 'off' }
  | { mode: 'wubi86'; index_sha256: string }
  | {
      mode: 'on'
      default_enabled?: 'platform'
      active: BuiltinImeSchemeId
      schemes: readonly BuiltinImeSchemeConfig[]
      pinyin_bigram?: PinyinBigramConfig
      pinyin_dictionaries?: readonly PinyinDictionaryConfig[]
      pinyin_dictionary_default?: PinyinDictionaryId
      pinyin_fuzzy_default?: readonly string[]
    }

export type BuiltinImeAppConfig = {
  schema_version: string
  builtin_ime: BuiltinImeConfig
}

export type BuiltinImeIndexPayload = {
  text: string
  sha256: string
}

export type BuiltinImeBinaryPayload = {
  bytes: Uint8Array
  sha256: string
}

export type BuiltinImeApi = {
  getConfig: () => Promise<BuiltinImeAppConfig>
  readIndex: (scheme: BuiltinImeSchemeId) => Promise<BuiltinImeIndexPayload>
  readDictionary: (id: PinyinDictionaryId) => Promise<BuiltinImeBinaryPayload>
  readBigram: () => Promise<BuiltinImeBinaryPayload>
}

export type BuiltinImePlan = {
  schemes: readonly BuiltinImeSchemeConfig[]
  startActive: boolean
  platformDecided: boolean
  pinyinDictionaries: readonly PinyinDictionaryConfig[]
  pinyinDictionaryDefault: PinyinDictionaryId | null
  pinyinFuzzyDefault: readonly string[]
  pinyinBigram: PinyinBigramConfig | null
}

export function isPinyinDictionaryId(value: unknown): value is PinyinDictionaryId {
  return value === 'rime-ice' || value === 'rime-pinyin-simp'
}

export function isBuiltinImeSchemeId(value: unknown): value is BuiltinImeSchemeId {
  return value === 'pinyin' || value === 'wubi86'
}

export function builtinImePlan(config: BuiltinImeAppConfig | null | undefined): BuiltinImePlan {
  const ime = config?.builtin_ime
  if (!ime || ime.mode === 'off') {
    return {
      schemes: [],
      startActive: false,
      platformDecided: false,
      pinyinDictionaries: [],
      pinyinDictionaryDefault: null,
      pinyinFuzzyDefault: [],
      pinyinBigram: null
    }
  }
  if (ime.mode === 'wubi86') {
    return {
      schemes: [{ id: 'wubi86', index_sha256: ime.index_sha256 }],
      startActive: false,
      platformDecided: false,
      pinyinDictionaries: [],
      pinyinDictionaryDefault: null,
      pinyinFuzzyDefault: [],
      pinyinBigram: null
    }
  }
  return {
    schemes: ime.schemes,
    startActive: true,
    platformDecided: ime.default_enabled === 'platform',
    pinyinDictionaries: ime.pinyin_dictionaries ?? [],
    pinyinDictionaryDefault: ime.pinyin_dictionary_default ?? null,
    pinyinFuzzyDefault: ime.pinyin_fuzzy_default ?? [],
    pinyinBigram: ime.pinyin_bigram ?? null
  }
}

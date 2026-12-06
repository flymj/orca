import { app } from 'electron'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BUILTIN_IME_CONFIG_SCHEMA,
  BUILTIN_IME_SCHEME_ASSETS,
  DEFAULT_PINYIN_DICTIONARY,
  PINYIN_BIGRAM,
  PINYIN_DICTIONARIES,
  PINYIN_DICTIONARY_IDS,
  isPinyinDictionaryId,
  type BuiltinImeAppConfig,
  type BuiltinImeBinaryPayload,
  type BuiltinImeIndexPayload,
  type BuiltinImeMode,
  type BuiltinImeSchemeId,
  type PinyinDictionaryId
} from '../../shared/builtin-ime/builtin-ime-contract'
import { parseFuzzyRules } from '../../shared/builtin-ime/pinyin-fuzzy'

const indexCache = new Map<BuiltinImeSchemeId, Promise<BuiltinImeIndexPayload>>()
const dictionaryCache = new Map<PinyinDictionaryId, Promise<BuiltinImeBinaryPayload>>()
let bigramCache: Promise<BuiltinImeBinaryPayload> | null = null

function resolveBuiltinImeAssetRoot(): string | null {
  const candidates = [
    join(process.resourcesPath, 'ime'),
    join(app.getAppPath(), 'resources', 'ime'),
    join(process.cwd(), 'resources', 'ime')
  ]
  for (const dir of candidates) {
    if (existsSync(dir)) {
      return dir
    }
  }
  return null
}

function readModeOverride(env: NodeJS.ProcessEnv = process.env): {
  mode: BuiltinImeMode
  explicit: boolean
} {
  const raw = (env.ORCA_BUILTIN_IME ?? env.AERIE_WEB_BUILTIN_IME ?? '').trim().toLowerCase()
  if (!raw) {
    return { mode: 'on', explicit: false }
  }
  if (raw === 'off' || raw === 'on' || raw === 'pinyin' || raw === 'wubi86') {
    return { mode: raw, explicit: true }
  }
  return { mode: 'on', explicit: false }
}

function readDefaultDictionary(env: NodeJS.ProcessEnv = process.env): PinyinDictionaryId {
  const raw = (env.ORCA_PINYIN_DICTIONARY ?? env.AERIE_PINYIN_DICTIONARY ?? '').trim().toLowerCase()
  return isPinyinDictionaryId(raw) ? raw : DEFAULT_PINYIN_DICTIONARY
}

function readDefaultFuzzy(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseFuzzyRules(env.ORCA_PINYIN_FUZZY ?? env.AERIE_PINYIN_FUZZY ?? 'off')
}

function schemesForMode(mode: BuiltinImeMode): readonly BuiltinImeSchemeId[] {
  if (mode === 'on') {
    return ['pinyin', 'wubi86']
  }
  if (mode === 'pinyin' || mode === 'wubi86') {
    return [mode]
  }
  return []
}

function resolveExistingAssetPath(relativePath: string): string | null {
  const root = resolveBuiltinImeAssetRoot()
  if (!root) {
    return null
  }
  const fullPath = join(root, relativePath)
  return existsSync(fullPath) ? fullPath : null
}

export function getBuiltinImeConfig(env: NodeJS.ProcessEnv = process.env): BuiltinImeAppConfig {
  const { mode, explicit } = readModeOverride(env)
  const requestedSchemes = schemesForMode(mode)
  const availableSchemes = requestedSchemes.filter((id) =>
    Boolean(resolveExistingAssetPath(BUILTIN_IME_SCHEME_ASSETS[id].relativePath))
  )
  if (availableSchemes.length === 0) {
    return { schema_version: BUILTIN_IME_CONFIG_SCHEMA, builtin_ime: { mode: 'off' } }
  }
  if (mode === 'wubi86') {
    return {
      schema_version: BUILTIN_IME_CONFIG_SCHEMA,
      builtin_ime: {
        mode: 'wubi86',
        index_sha256: BUILTIN_IME_SCHEME_ASSETS.wubi86.sha256
      }
    }
  }
  const hasPinyin = availableSchemes.includes('pinyin')
  const dictionaries = hasPinyin
    ? PINYIN_DICTIONARY_IDS.filter((id) =>
        Boolean(resolveExistingAssetPath(PINYIN_DICTIONARIES[id].relativePath))
      ).map((id) => ({
        id,
        sha256: PINYIN_DICTIONARIES[id].sha256,
        bytes: PINYIN_DICTIONARIES[id].bytes
      }))
    : []
  const hasBigram = hasPinyin && Boolean(resolveExistingAssetPath(PINYIN_BIGRAM.relativePath))
  const defaultDictionary = readDefaultDictionary(env)
  const resolvedDefaultDictionary =
    dictionaries.find((entry) => entry.id === defaultDictionary)?.id ?? dictionaries[0]?.id
  return {
    schema_version: BUILTIN_IME_CONFIG_SCHEMA,
    builtin_ime: {
      mode: 'on',
      ...(!explicit ? { default_enabled: 'platform' as const } : {}),
      active: availableSchemes[0],
      schemes: availableSchemes.map((id) => ({
        id,
        index_sha256: BUILTIN_IME_SCHEME_ASSETS[id].sha256
      })),
      ...(hasBigram
        ? {
            pinyin_bigram: {
              sha256: PINYIN_BIGRAM.sha256,
              bytes: PINYIN_BIGRAM.bytes
            }
          }
        : {}),
      ...(dictionaries.length > 0
        ? {
            pinyin_dictionaries: dictionaries,
            pinyin_dictionary_default: resolvedDefaultDictionary,
            pinyin_fuzzy_default: readDefaultFuzzy(env)
          }
        : {})
    }
  }
}

export function readBuiltinImeIndex(scheme: BuiltinImeSchemeId): Promise<BuiltinImeIndexPayload> {
  const existing = indexCache.get(scheme)
  if (existing) {
    return existing
  }
  const asset = BUILTIN_IME_SCHEME_ASSETS[scheme]
  const filePath = resolveExistingAssetPath(asset.relativePath)
  if (!filePath) {
    return Promise.reject(new Error(`Built-in IME index asset not found for scheme: ${scheme}`))
  }
  const pending = readFile(filePath, 'utf8')
    .then((text) => ({ text, sha256: asset.sha256 }))
    .catch((error: unknown) => {
      indexCache.delete(scheme)
      throw error
    })
  indexCache.set(scheme, pending)
  return pending
}

export function readBuiltinImeDictionary(id: PinyinDictionaryId): Promise<BuiltinImeBinaryPayload> {
  const existing = dictionaryCache.get(id)
  if (existing) {
    return existing
  }
  const asset = PINYIN_DICTIONARIES[id]
  const filePath = resolveExistingAssetPath(asset.relativePath)
  if (!filePath) {
    return Promise.reject(new Error(`Built-in IME dictionary asset not found: ${id}`))
  }
  const pending = readFile(filePath)
    .then((buffer) => ({
      bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
      sha256: asset.sha256
    }))
    .catch((error: unknown) => {
      dictionaryCache.delete(id)
      throw error
    })
  dictionaryCache.set(id, pending)
  return pending
}

export function readBuiltinImeBigram(): Promise<BuiltinImeBinaryPayload> {
  if (bigramCache) {
    return bigramCache
  }
  const filePath = resolveExistingAssetPath(PINYIN_BIGRAM.relativePath)
  if (!filePath) {
    return Promise.reject(new Error('Built-in IME bigram asset not found'))
  }
  bigramCache = readFile(filePath)
    .then((buffer) => ({
      bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
      sha256: PINYIN_BIGRAM.sha256
    }))
    .catch((error: unknown) => {
      bigramCache = null
      throw error
    })
  return bigramCache
}

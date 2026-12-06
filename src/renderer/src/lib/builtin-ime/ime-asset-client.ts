import type {
  BuiltinImeSchemeId,
  PinyinBigramConfig,
  PinyinDictionaryConfig
} from '../../../../shared/builtin-ime/builtin-ime-contract'
import { parseImeIndex } from './core/index-format'
import { PinyinBigram } from './core/pinyin-bigram'
import { PinyinDictionary } from './core/pinyin-dict'
import { PinyinScheme } from './core/pinyin'
import type { ImeScheme } from './core/types'
import { WubiScheme } from './core/wubi'
import { fetchBuiltinImeConfig, getBuiltinImeHostApi } from './ime-config-client'

export { fetchBuiltinImeConfig }

const INDEX_FORMAT: Record<
  BuiltinImeSchemeId,
  { maxCodeLength: number; lastCodeCharCode: number }
> = {
  wubi86: { maxCodeLength: 4, lastCodeCharCode: 121 },
  pinyin: { maxCodeLength: 24, lastCodeCharCode: 122 }
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer
  }
  return bytes.slice().buffer
}

async function verifyBytes(bytes: Uint8Array, expectedSha256: string, what: string): Promise<void> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    return
  }
  const actual = hex(await subtle.digest('SHA-256', toArrayBuffer(bytes)))
  if (actual !== expectedSha256) {
    throw new Error(`${what} digest mismatch`)
  }
}

export async function loadBuiltinImeIndexScheme(
  id: BuiltinImeSchemeId,
  expectedSha256: string
): Promise<ImeScheme> {
  const api = getBuiltinImeHostApi()
  if (!api) {
    throw new Error('Built-in IME host API is unavailable')
  }
  const payload = await api.readIndex(id)
  if (!payload || payload.sha256 !== expectedSha256) {
    throw new Error(`Built-in IME index digest mismatch for ${id}`)
  }
  const index = parseImeIndex(payload.text, INDEX_FORMAT[id])
  return id === 'pinyin' ? new PinyinScheme(index) : new WubiScheme(index)
}

export async function loadBuiltinImePinyinDictionary(
  spec: PinyinDictionaryConfig
): Promise<PinyinDictionary> {
  const api = getBuiltinImeHostApi()
  if (!api) {
    throw new Error('Built-in IME host API is unavailable')
  }
  const payload = await api.readDictionary(spec.id)
  if (!payload || payload.sha256 !== spec.sha256) {
    throw new Error('dictionary digest header mismatch')
  }
  const bytes = payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes)
  await verifyBytes(bytes, spec.sha256, 'dictionary')
  return PinyinDictionary.decode(bytes)
}

export async function loadBuiltinImePinyinBigram(spec: PinyinBigramConfig): Promise<PinyinBigram> {
  const api = getBuiltinImeHostApi()
  if (!api) {
    throw new Error('Built-in IME host API is unavailable')
  }
  const payload = await api.readBigram()
  if (!payload || payload.sha256 !== spec.sha256) {
    throw new Error('bigram digest header mismatch')
  }
  const bytes = payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes)
  await verifyBytes(bytes, spec.sha256, 'bigram')
  return PinyinBigram.decode(bytes)
}

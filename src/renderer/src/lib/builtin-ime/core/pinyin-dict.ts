export const PINYIN_DICT_MAGIC = 'APYD'
export const PINYIN_DICT_FORMAT_VERSION = 2

const HEADER_BYTES = 40

export type PinyinDictEntry = {
  syllables: string[]
  text: string
  weight: number
}

export type EntryRange = readonly [start: number, end: number]

function pad4(bytes: number): number {
  return (bytes + 3) & ~3
}

function toAlignedBuffer(input: ArrayBuffer | Uint8Array): {
  buffer: ArrayBuffer
  byteOffset: number
  byteLength: number
} {
  if (input instanceof Uint8Array) {
    if (input.byteOffset % 4 === 0 && input.buffer instanceof ArrayBuffer) {
      return {
        buffer: input.buffer,
        byteOffset: input.byteOffset,
        byteLength: input.byteLength
      }
    }
    const copy = new Uint8Array(input.byteLength)
    copy.set(input)
    return { buffer: copy.buffer, byteOffset: 0, byteLength: copy.byteLength }
  }
  return { buffer: input, byteOffset: 0, byteLength: input.byteLength }
}

/** Read-only view over a v2 binary Pinyin dictionary ("APYD"); typed arrays alias the input buffer. */
export class PinyinDictionary {
  readonly title: string
  readonly syllables: readonly string[]
  readonly entryCount: number
  private readonly syllableIds: Map<string, number>
  private readonly seqStart: Uint32Array
  private readonly textStart: Uint32Array
  private readonly weights: Uint32Array
  private readonly sequence: Uint16Array
  private readonly text: string

  private constructor(buffer: ArrayBuffer, byteOffset: number, byteLength: number) {
    if (byteLength < HEADER_BYTES) {
      throw new Error('Pinyin dictionary is truncated')
    }
    const bytes = new Uint8Array(buffer, byteOffset, byteLength)
    const view = new DataView(buffer, byteOffset, byteLength)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    if (decoder.decode(bytes.subarray(0, 4)) !== PINYIN_DICT_MAGIC) {
      throw new Error('Not a pinyin dictionary (bad magic)')
    }
    const version = view.getUint32(4, true)
    if (version !== PINYIN_DICT_FORMAT_VERSION) {
      throw new Error(`Unsupported pinyin dictionary format version ${version}`)
    }
    const entryCount = view.getUint32(8, true)
    const syllableCount = view.getUint32(12, true)
    const seqLength = view.getUint32(16, true)
    const textUnits = view.getUint32(20, true)
    const titleBytes = view.getUint32(24, true)
    const tableBytes = view.getUint32(28, true)
    const textBytes = view.getUint32(32, true)

    const titleOffset = HEADER_BYTES
    const tableOffset = titleOffset + pad4(titleBytes)
    const seqStartOffset = tableOffset + pad4(tableBytes)
    const textStartOffset = seqStartOffset + (entryCount + 1) * 4
    const weightsOffset = textStartOffset + (entryCount + 1) * 4
    const seqOffset = weightsOffset + entryCount * 4
    const textOffset = seqOffset + pad4(seqLength * 2)
    const total = textOffset + pad4(textBytes)
    if (total > byteLength) {
      throw new Error('Pinyin dictionary is truncated')
    }

    this.title = decoder.decode(bytes.subarray(titleOffset, titleOffset + titleBytes))
    const table = decoder.decode(bytes.subarray(tableOffset, tableOffset + tableBytes))
    this.syllables = tableBytes === 0 ? [] : table.split('\n')
    if (this.syllables.length !== syllableCount) {
      throw new Error('Pinyin dictionary syllable table is inconsistent')
    }
    this.syllableIds = new Map()
    this.syllables.forEach((syllable, id) => this.syllableIds.set(syllable, id))
    this.entryCount = entryCount
    this.seqStart = new Uint32Array(buffer, byteOffset + seqStartOffset, entryCount + 1)
    this.textStart = new Uint32Array(buffer, byteOffset + textStartOffset, entryCount + 1)
    this.weights = new Uint32Array(buffer, byteOffset + weightsOffset, entryCount)
    this.sequence = new Uint16Array(buffer, byteOffset + seqOffset, seqLength)
    this.text = decoder.decode(bytes.subarray(textOffset, textOffset + textBytes))
    if (
      this.text.length !== textUnits ||
      this.seqStart[entryCount] !== seqLength ||
      this.textStart[entryCount] !== textUnits
    ) {
      throw new Error('Pinyin dictionary sections are inconsistent')
    }
  }

  static decode(input: ArrayBuffer | Uint8Array): PinyinDictionary {
    const aligned = toAlignedBuffer(input)
    return new PinyinDictionary(aligned.buffer, aligned.byteOffset, aligned.byteLength)
  }

  syllableId(syllable: string): number {
    return this.syllableIds.get(syllable) ?? -1
  }

  syllableIdsWithPrefix(prefix: string): EntryRange {
    const names = this.syllables
    let low = 0
    let high = names.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (names[middle] < prefix) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    let end = low
    while (end < names.length && names[end].startsWith(prefix)) {
      end += 1
    }
    return [low, end]
  }

  syllableCount(index: number): number {
    return this.seqStart[index + 1] - this.seqStart[index]
  }

  syllableIdsOf(index: number): Uint16Array {
    return this.sequence.subarray(this.seqStart[index], this.seqStart[index + 1])
  }

  syllableIdAt(index: number, position: number): number {
    const from = this.seqStart[index]
    return from + position < this.seqStart[index + 1] ? this.sequence[from + position] : -1
  }

  textOf(index: number): string {
    return this.text.slice(this.textStart[index], this.textStart[index + 1])
  }

  weightOf(index: number): number {
    return this.weights[index]
  }

  entry(index: number): PinyinDictEntry {
    if (index < 0 || index >= this.entryCount) {
      throw new RangeError(`Pinyin entry ${index} is out of range`)
    }
    const ids = this.syllableIdsOf(index)
    const syllables = Array.from({ length: ids.length }, (_unused, pos) => this.syllables[ids[pos]])
    return { syllables, text: this.textOf(index), weight: this.weightOf(index) }
  }

  exactRange(ids: ArrayLike<number>): EntryRange {
    const start = this.lowerBound(ids, false)
    const end = this.upperBound(ids, false)
    return [start, end]
  }

  prefixRange(ids: ArrayLike<number>): EntryRange {
    const start = this.lowerBound(ids, true)
    const end = this.upperBound(ids, true)
    return [start, end]
  }

  lookup(syllables: readonly string[]): PinyinDictEntry[] {
    const ids: number[] = []
    for (const syllable of syllables) {
      const id = this.syllableId(syllable)
      if (id < 0) {
        return []
      }
      ids.push(id)
    }
    const [start, end] = this.exactRange(ids)
    const output: PinyinDictEntry[] = []
    for (let index = start; index < end; index += 1) {
      output.push(this.entry(index))
    }
    return output
  }

  private compare(index: number, ids: ArrayLike<number>, prefix: boolean): number {
    const from = this.seqStart[index]
    const entryLength = this.seqStart[index + 1] - from
    const shared = Math.min(entryLength, ids.length)
    for (let position = 0; position < shared; position += 1) {
      const difference = this.sequence[from + position] - ids[position]
      if (difference !== 0) {
        return difference
      }
    }
    if (prefix) {
      return entryLength < ids.length ? -1 : 0
    }
    return entryLength - ids.length
  }

  private lowerBound(ids: ArrayLike<number>, prefix: boolean): number {
    let low = 0
    let high = this.entryCount
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.compare(middle, ids, prefix) < 0) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    return low
  }

  private upperBound(ids: ArrayLike<number>, prefix: boolean): number {
    let low = 0
    let high = this.entryCount
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.compare(middle, ids, prefix) <= 0) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    return low
  }
}

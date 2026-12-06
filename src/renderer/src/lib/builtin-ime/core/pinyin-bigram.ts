export const PINYIN_BIGRAM_MAGIC = 'APBG'
export const PINYIN_BIGRAM_FORMAT_VERSION = 1
export const BIGRAM_START_TEXT = '\u0002'
export const BIGRAM_END_TEXT = '\u0003'

const HEADER_BYTES = 48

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

/** Read-only view over an encoded bigram language model ("APBG"); count arrays alias the input buffer. */
export class PinyinBigram {
  static readonly START = 0
  static readonly END = 1

  readonly title: string
  readonly wordCount: number
  readonly pairCount: number
  readonly totalTokens: number
  private readonly textStart: Uint32Array
  private readonly counts: Uint32Array
  private readonly successors: Uint32Array
  private readonly pairStart: Uint32Array
  private readonly pairWord: Uint32Array
  private readonly pairCounts: Uint32Array
  private readonly text: string

  private constructor(buffer: ArrayBuffer, byteOffset: number, byteLength: number) {
    if (byteLength < HEADER_BYTES) {
      throw new Error('Pinyin bigram is truncated')
    }
    const bytes = new Uint8Array(buffer, byteOffset, byteLength)
    const view = new DataView(buffer, byteOffset, byteLength)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    if (decoder.decode(bytes.subarray(0, 4)) !== PINYIN_BIGRAM_MAGIC) {
      throw new Error('Not a pinyin bigram model (bad magic)')
    }
    const version = view.getUint32(4, true)
    if (version !== PINYIN_BIGRAM_FORMAT_VERSION) {
      throw new Error(`Unsupported pinyin bigram format version ${version}`)
    }
    const wordTotal = view.getUint32(8, true)
    const pairTotal = view.getUint32(12, true)
    const titleBytes = view.getUint32(16, true)
    const textBytes = view.getUint32(20, true)
    const textUnits = view.getUint32(24, true)
    if (wordTotal < 2) {
      throw new Error('Pinyin bigram is missing its sentinel words')
    }

    const titleOffset = HEADER_BYTES
    const textStartOffset = titleOffset + pad4(titleBytes)
    const countOffset = textStartOffset + (wordTotal + 1) * 4
    const successorOffset = countOffset + wordTotal * 4
    const pairStartOffset = successorOffset + wordTotal * 4
    const pairWordOffset = pairStartOffset + (wordTotal + 1) * 4
    const pairCountOffset = pairWordOffset + pairTotal * 4
    const textOffset = pairCountOffset + pairTotal * 4
    const total = textOffset + pad4(textBytes)
    if (total > byteLength) {
      throw new Error('Pinyin bigram is truncated')
    }

    this.title = decoder.decode(bytes.subarray(titleOffset, titleOffset + titleBytes))
    this.totalTokens = view.getFloat64(28, true)
    this.wordCount = wordTotal
    this.pairCount = pairTotal
    this.textStart = new Uint32Array(buffer, byteOffset + textStartOffset, wordTotal + 1)
    this.counts = new Uint32Array(buffer, byteOffset + countOffset, wordTotal)
    this.successors = new Uint32Array(buffer, byteOffset + successorOffset, wordTotal)
    this.pairStart = new Uint32Array(buffer, byteOffset + pairStartOffset, wordTotal + 1)
    this.pairWord = new Uint32Array(buffer, byteOffset + pairWordOffset, pairTotal)
    this.pairCounts = new Uint32Array(buffer, byteOffset + pairCountOffset, pairTotal)
    this.text = decoder.decode(bytes.subarray(textOffset, textOffset + textBytes))
    if (
      this.text.length !== textUnits ||
      this.textStart[wordTotal] !== textUnits ||
      this.pairStart[wordTotal] !== pairTotal
    ) {
      throw new Error('Pinyin bigram sections are inconsistent')
    }
    for (let id = 0; id < wordTotal; id += 1) {
      if (this.textStart[id] > this.textStart[id + 1]) {
        throw new Error('Pinyin bigram text offsets are inconsistent')
      }
      if (
        id > 0 &&
        this.compareAt(id - 1, this.text, this.textStart[id], this.textStart[id + 1]) >= 0
      ) {
        throw new Error('Pinyin bigram words are inconsistent')
      }
    }
    if (this.wordId(BIGRAM_START_TEXT) !== 0 || this.wordId(BIGRAM_END_TEXT) !== 1) {
      throw new Error('Pinyin bigram words are inconsistent')
    }
  }

  private compareAt(id: number, other: string, from: number, to: number): number {
    const start = this.textStart[id]
    const length = this.textStart[id + 1] - start
    const otherLength = to - from
    const shared = Math.min(length, otherLength)
    for (let index = 0; index < shared; index += 1) {
      const difference = this.text.charCodeAt(start + index) - other.charCodeAt(from + index)
      if (difference !== 0) {
        return difference
      }
    }
    return length - otherLength
  }

  static decode(input: ArrayBuffer | Uint8Array): PinyinBigram {
    const aligned = toAlignedBuffer(input)
    return new PinyinBigram(aligned.buffer, aligned.byteOffset, aligned.byteLength)
  }

  wordId(text: string): number {
    let low = 0
    let high = this.wordCount
    while (low < high) {
      const middle = (low + high) >> 1
      const order = this.compareAt(middle, text, 0, text.length)
      if (order === 0) {
        return middle
      }
      if (order < 0) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    return -1
  }

  textOf(id: number): string {
    return this.text.slice(this.textStart[id], this.textStart[id + 1])
  }

  countOf(id: number): number {
    return this.counts[id]
  }

  successorTypes(id: number): number {
    return this.successors[id]
  }

  pairCountOf(prevId: number, nextId: number): number {
    if (prevId < 0 || prevId >= this.wordCount) {
      return 0
    }
    let low = this.pairStart[prevId]
    let high = this.pairStart[prevId + 1]
    while (low < high) {
      const middle = (low + high) >> 1
      const value = this.pairWord[middle]
      if (value < nextId) {
        low = middle + 1
      } else if (value > nextId) {
        high = middle
      } else {
        return this.pairCounts[middle]
      }
    }
    return 0
  }

  logTransition(prevId: number, nextId: number, pUniB: number): number {
    if (prevId < 0 || prevId >= this.wordCount) {
      return Math.log(pUniB)
    }
    const count = this.counts[prevId]
    const types = this.successors[prevId]
    const lambda = count + types > 0 ? count / (count + types) : 0
    const pair = nextId < 0 ? 0 : this.pairCountOf(prevId, nextId)
    if (pair > 0) {
      return Math.log((lambda * pair) / count + (1 - lambda) * pUniB)
    }
    return Math.log((1 - lambda) * pUniB)
  }
}

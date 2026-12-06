import type { EntryRange, PinyinDictionary } from './pinyin-dict'
import {
  fuzzyInitials,
  fuzzyVariants,
  splitSyllable,
  type FuzzyRuleId
} from '../../../../../shared/builtin-ime/pinyin-fuzzy'

export const PINYIN_INITIALS: readonly string[] = [
  'b',
  'p',
  'm',
  'f',
  'd',
  't',
  'n',
  'l',
  'g',
  'k',
  'h',
  'j',
  'q',
  'x',
  'r',
  'z',
  'c',
  's',
  'y',
  'w',
  'zh',
  'ch',
  'sh'
]

export type PinyinSegmentKind = 'full' | 'initial' | 'partial' | 'fuzzy'

export type PinyinSegment = {
  start: number
  end: number
  next: number
  ids: EntryRange
  kind: PinyinSegmentKind
}

const INITIAL_SET: ReadonlySet<string> = new Set(PINYIN_INITIALS)
const inventories = new WeakMap<PinyinDictionary, PinyinSyllableInventory>()

export class PinyinSyllableInventory {
  readonly syllables: ReadonlySet<string>
  readonly maxLength: number
  private readonly prefixRanges = new Map<string, EntryRange | null>()
  private readonly fuzzyIds = new Map<string, readonly number[]>()
  private cachedTotalWeight = -1

  constructor(readonly dictionary: PinyinDictionary) {
    this.syllables = new Set(dictionary.syllables)
    let max = 0
    for (const syllable of dictionary.syllables) {
      max = Math.max(max, syllable.length)
    }
    this.maxLength = max
  }

  get totalWeight(): number {
    if (this.cachedTotalWeight < 0) {
      let total = 0
      for (let entry = 0; entry < this.dictionary.entryCount; entry += 1) {
        total += this.dictionary.weightOf(entry)
      }
      this.cachedTotalWeight = total
    }
    return this.cachedTotalWeight
  }

  static of(dictionary: PinyinDictionary): PinyinSyllableInventory {
    let inventory = inventories.get(dictionary)
    if (!inventory) {
      inventory = new PinyinSyllableInventory(dictionary)
      inventories.set(dictionary, inventory)
    }
    return inventory
  }

  fuzzySyllableIds(
    slice: string,
    rules: readonly FuzzyRuleId[],
    rulesKey: string
  ): readonly number[] {
    const key = `${rulesKey}|${slice}`
    let ids = this.fuzzyIds.get(key)
    if (!ids) {
      const found: number[] = []
      for (const variant of fuzzyVariants(slice, rules)) {
        if (this.syllables.has(variant)) {
          found.push(this.dictionary.syllableId(variant))
        }
      }
      ids = found
      this.fuzzyIds.set(key, ids)
    }
    return ids
  }

  prefixRange(prefix: string): EntryRange | null {
    let range = this.prefixRanges.get(prefix)
    if (range === undefined) {
      const found = this.dictionary.syllableIdsWithPrefix(prefix)
      range = found[1] > found[0] ? found : null
      this.prefixRanges.set(prefix, range)
    }
    return range
  }
}

function subtractRanges(range: EntryRange, covered: readonly EntryRange[]): EntryRange[] {
  let pieces: EntryRange[] = [range]
  for (const [lo, hi] of covered) {
    const next: EntryRange[] = []
    for (const piece of pieces) {
      if (hi <= piece[0] || lo >= piece[1]) {
        next.push(piece)
        continue
      }
      if (lo > piece[0]) {
        next.push([piece[0], lo])
      }
      if (hi < piece[1]) {
        next.push([hi, piece[1]])
      }
    }
    pieces = next
  }
  return pieces
}

export function segmentsAt(
  inventory: PinyinSyllableInventory,
  buffer: string,
  start: number,
  rules: readonly FuzzyRuleId[] = []
): PinyinSegment[] {
  const output: PinyinSegment[] = []
  if (start >= buffer.length || buffer[start] === "'") {
    return output
  }
  let chunkEnd = buffer.indexOf("'", start)
  if (chunkEnd < 0) {
    chunkEnd = buffer.length
  }
  const lastChunk = chunkEnd === buffer.length
  const next = (end: number): number => (end === chunkEnd && !lastChunk ? end + 1 : end)
  const dictionary = inventory.dictionary

  const rulesKey = rules.join(',')
  const fuzzy: PinyinSegment[] = []
  const longest = Math.min(chunkEnd, start + inventory.maxLength)
  for (let end = longest; end > start; end -= 1) {
    const slice = buffer.slice(start, end)
    if (inventory.syllables.has(slice)) {
      const id = dictionary.syllableId(slice)
      output.push({ start, end, next: next(end), ids: [id, id + 1], kind: 'full' })
    }
    if (rules.length > 0) {
      for (const id of inventory.fuzzySyllableIds(slice, rules, rulesKey)) {
        fuzzy.push({ start, end, next: next(end), ids: [id, id + 1], kind: 'fuzzy' })
      }
    }
  }
  output.push(...fuzzy)

  for (const length of [2, 1]) {
    const end = start + length
    if (end > chunkEnd) {
      continue
    }
    const slice = buffer.slice(start, end)
    if (length === 2 && slice !== 'zh' && slice !== 'ch' && slice !== 'sh') {
      continue
    }
    if (!INITIAL_SET.has(slice)) {
      continue
    }
    const range = inventory.prefixRange(slice)
    if (range) {
      output.push({ start, end, next: next(end), ids: range, kind: 'initial' })
    }
    if (rules.length === 0) {
      continue
    }
    const covered: EntryRange[] = range ? [range] : []
    for (const other of fuzzyInitials(slice, rules)) {
      const otherRange = inventory.prefixRange(other)
      if (!otherRange) {
        continue
      }
      for (const part of subtractRanges(otherRange, covered)) {
        covered.push(part)
        output.push({ start, end, next: next(end), ids: part, kind: 'fuzzy' })
      }
    }
  }

  if (lastChunk) {
    const slice = buffer.slice(start, chunkEnd)
    if (slice.length >= 2 && !INITIAL_SET.has(slice) && !inventory.syllables.has(slice)) {
      const range = inventory.prefixRange(slice)
      if (range) {
        output.push({ start, end: chunkEnd, next: chunkEnd, ids: range, kind: 'partial' })
      }
      if (rules.length > 0) {
        const { initial } = splitSyllable(slice)
        for (const other of fuzzyInitials(initial, rules)) {
          const swapped = inventory.prefixRange(other + slice.slice(initial.length))
          const duplicate = (segment: PinyinSegment): boolean =>
            segment.end === chunkEnd &&
            segment.kind === 'fuzzy' &&
            segment.ids[0] === swapped?.[0] &&
            segment.ids[1] === swapped[1]
          if (swapped && !output.some(duplicate)) {
            output.push({ start, end: chunkEnd, next: chunkEnd, ids: swapped, kind: 'fuzzy' })
          }
        }
      }
    }
  }
  return output
}

import type { PinyinDictionary } from './pinyin-dict'
import type { PinyinLearningStore } from './pinyin-learning'
import type { SmartPinyinCandidate } from './pinyin-lookup-rank'
import { type PinyinSegment, type PinyinSyllableInventory, segmentsAt } from './pinyin-segment'
import type { FuzzyRuleId } from '../../../../../shared/builtin-ime/pinyin-fuzzy'

export type CommittedSegment = {
  text: string
  key: string
  user: boolean
  parts?: { text: string; key: string }[]
  consumedChars: string
}

export function recordCommittedUnits(
  dictionary: PinyinDictionary,
  learning: PinyinLearningStore | null,
  units: readonly CommittedSegment[]
): void {
  if (!learning) {
    return
  }
  for (const unit of units) {
    if (!unit.key) {
      continue
    }
    learning.recordSelection(unit.key, unit.text)
    for (const part of unit.parts ?? []) {
      learning.recordSelection(part.key, part.text)
    }
    if (unit.user || (unit.parts && unit.parts.length >= 2)) {
      learning.recordWord(unit.key, unit.text)
    }
  }
  if (units.length < 2 || units.some((unit) => !unit.key)) {
    return
  }
  const key = units.map((unit) => unit.key).join(' ')
  const text = units.map((unit) => unit.text).join('')
  if (dictionary.lookup(key.split(' ')).some((entry) => entry.text === text)) {
    return
  }
  learning.recordWord(key, text)
}

export function matchUserWordCandidates(
  dictionary: PinyinDictionary,
  inventory: PinyinSyllableInventory,
  learning: PinyinLearningStore | null,
  buffer: string,
  rules: readonly FuzzyRuleId[]
): SmartPinyinCandidate[] {
  if (!learning || learning.size === 0) {
    return []
  }
  const segmentCache = new Map<number, PinyinSegment[]>()
  const segmentsFor = (position: number): PinyinSegment[] => {
    let segments = segmentCache.get(position)
    if (!segments) {
      segments = segmentsAt(inventory, buffer, position, rules)
      segmentCache.set(position, segments)
    }
    return segments
  }
  const output: SmartPinyinCandidate[] = []
  for (const word of learning.allWords()) {
    const syllables = word.key.split(' ')
    const ids = syllables.map((syllable) => dictionary.syllableId(syllable))
    if (ids.some((id) => id < 0) || syllables.length > buffer.length) {
      continue
    }
    const slices: string[] = []
    const match = (index: number, position: number): boolean => {
      if (index === ids.length) {
        return position >= buffer.length
      }
      for (const segment of segmentsFor(position)) {
        if (ids[index] < segment.ids[0] || ids[index] >= segment.ids[1]) {
          continue
        }
        slices.push(buffer.slice(segment.start, segment.end))
        if (match(index + 1, segment.next)) {
          return true
        }
        slices.pop()
      }
      return false
    }
    if (!match(0, 0)) {
      continue
    }
    output.push({
      text: word.text,
      consume: buffer.length,
      pathSegments: slices.slice(),
      key: word.key,
      user: true
    })
  }
  return output
}

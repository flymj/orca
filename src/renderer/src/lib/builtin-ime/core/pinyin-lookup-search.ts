import type { PinyinDictionary } from './pinyin-dict'
import type { FuzzyRuleId } from '../../../../../shared/builtin-ime/pinyin-fuzzy'
import { type PinyinSegment, type PinyinSyllableInventory, segmentsAt } from './pinyin-segment'

export const DEFAULT_MAX_EXPANSIONS = 20000
const EXACT_PER_STATE = 64
const EXTENSIONS_PER_STATE = 5
export const FUZZY_WEIGHT_FACTOR = 0.5

export type SearchState = {
  position: number
  lo: number
  hi: number
  exactEnd: number
  depth: number
  looseSegments: number
  fuzzySegments: number
  parent: SearchState | null
  segment: PinyinSegment | null
}

export type RawCandidate = {
  entry: number
  weight: number
  state: SearchState
  extension: boolean
}

export type SearchResult = {
  raw: RawCandidate[]
  expansions: number
}

function lowerBoundId(
  dictionary: PinyinDictionary,
  from: number,
  to: number,
  depth: number,
  target: number
): number {
  let low = from
  let high = to
  while (low < high) {
    const middle = (low + high) >> 1
    if (dictionary.syllableIdAt(middle, depth) < target) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

function endOfId(
  dictionary: PinyinDictionary,
  k: number,
  to: number,
  depth: number,
  id: number
): number {
  let step = 1
  let low = k + 1
  let high = low
  while (high < to && dictionary.syllableIdAt(high, depth) === id) {
    low = high + 1
    high = Math.min(to, high + step)
    step *= 2
  }
  high = Math.min(high, to)
  while (low < high) {
    const middle = (low + high) >> 1
    if (dictionary.syllableIdAt(middle, depth) === id) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

export function exactEndOf(
  dictionary: PinyinDictionary,
  lo: number,
  hi: number,
  length: number
): number {
  let low = lo
  let high = hi
  while (low < high) {
    const middle = (low + high) >> 1
    if (dictionary.syllableCount(middle) <= length) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

export function forEachChild(
  dictionary: PinyinDictionary,
  from: number,
  hi: number,
  depth: number,
  idLow: number,
  idHigh: number,
  visit: (id: number, start: number, end: number) => boolean
): void {
  let k = lowerBoundId(dictionary, from, hi, depth, idLow)
  while (k < hi) {
    const id = dictionary.syllableIdAt(k, depth)
    if (id >= idHigh) {
      return
    }
    const end = endOfId(dictionary, k, hi, depth, id)
    if (!visit(id, k, end)) {
      return
    }
    k = end
  }
}

export function createRootState(dictionary: PinyinDictionary, position: number): SearchState {
  return {
    position,
    lo: 0,
    hi: dictionary.entryCount,
    exactEnd: 0,
    depth: 0,
    looseSegments: 0,
    fuzzySegments: 0,
    parent: null,
    segment: null
  }
}

export function createChildState(
  dictionary: PinyinDictionary,
  state: SearchState,
  segment: PinyinSegment,
  start: number,
  end: number
): SearchState {
  const depth = state.depth + 1
  return {
    position: segment.next,
    lo: start,
    hi: end,
    exactEnd: exactEndOf(dictionary, start, end, depth),
    depth,
    looseSegments: state.looseSegments + (segment.kind === 'full' ? 0 : 1),
    fuzzySegments: state.fuzzySegments + (segment.kind === 'fuzzy' ? 1 : 0),
    parent: state,
    segment
  }
}

function collect(
  dictionary: PinyinDictionary,
  state: SearchState,
  bufferLength: number,
  raw: RawCandidate[]
): void {
  const exactStop = Math.min(state.exactEnd, state.lo + EXACT_PER_STATE)
  for (let entry = state.lo; entry < exactStop; entry += 1) {
    raw.push({ entry, weight: dictionary.weightOf(entry), state, extension: false })
  }
  if (state.position < bufferLength || state.exactEnd >= state.hi) {
    return
  }
  const extensions: RawCandidate[] = []
  forEachChild(
    dictionary,
    state.exactEnd,
    state.hi,
    state.depth,
    0,
    Number.MAX_SAFE_INTEGER,
    (_id, start, end) => {
      if (dictionary.syllableCount(start) !== state.depth + 1) {
        return true
      }
      const stop = Math.min(end, start + EXTENSIONS_PER_STATE)
      for (
        let entry = start;
        entry < stop && dictionary.syllableCount(entry) === state.depth + 1;
        entry += 1
      ) {
        extensions.push({ entry, weight: dictionary.weightOf(entry), state, extension: true })
      }
      return true
    }
  )
  extensions.sort((a, b) => b.weight - a.weight)
  const limit = Math.min(EXTENSIONS_PER_STATE, extensions.length)
  for (let index = 0; index < limit; index += 1) {
    raw.push(extensions[index])
  }
}

export function searchCandidates(
  dictionary: PinyinDictionary,
  inventory: PinyinSyllableInventory,
  buffer: string,
  maxExpansions: number,
  rules: readonly FuzzyRuleId[] = []
): SearchResult {
  const raw: RawCandidate[] = []
  if (!buffer || dictionary.entryCount === 0) {
    return { raw, expansions: 0 }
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

  const root = createRootState(dictionary, 0)
  const queue: SearchState[] = [root]
  let expansions = 0
  let exhausted = false

  for (let head = 0; head < queue.length && !exhausted; head += 1) {
    const state = queue[head]
    if (state.position >= buffer.length) {
      continue
    }
    for (const segment of segmentsFor(state.position)) {
      forEachChild(
        dictionary,
        state.exactEnd,
        state.hi,
        state.depth,
        segment.ids[0],
        segment.ids[1],
        (_id, start, end) => {
          if (expansions >= maxExpansions) {
            exhausted = true
            return false
          }
          expansions += 1
          const child = createChildState(dictionary, state, segment, start, end)
          queue.push(child)
          collect(dictionary, child, buffer.length, raw)
          return true
        }
      )
      if (exhausted) {
        break
      }
    }
  }
  return { raw, expansions }
}

export function pathOf(buffer: string, state: SearchState): string[] {
  const path: string[] = []
  for (let node: SearchState | null = state; node?.segment; node = node.parent) {
    path.push(buffer.slice(node.segment.start, node.segment.end))
  }
  return path.toReversed()
}

export function syllableKeyOf(dictionary: PinyinDictionary, entry: number): string {
  const ids = dictionary.syllableIdsOf(entry)
  let key = ''
  for (let index = 0; index < ids.length; index += 1) {
    key += (index > 0 ? ' ' : '') + dictionary.syllables[ids[index]]
  }
  return key
}

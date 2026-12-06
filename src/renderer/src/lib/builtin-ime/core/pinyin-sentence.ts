import { PinyinBigram } from './pinyin-bigram'
import type { PinyinDictionary } from './pinyin-dict'
import type { FuzzyRuleId } from '../../../../../shared/builtin-ime/pinyin-fuzzy'
import {
  createChildState,
  createRootState,
  DEFAULT_MAX_EXPANSIONS,
  forEachChild,
  FUZZY_WEIGHT_FACTOR,
  pathOf,
  type SearchState
} from './pinyin-lookup-search'
import { type PinyinSegment, type PinyinSyllableInventory, segmentsAt } from './pinyin-segment'

export const LOOSE_PENALTY = 1
const DEFAULT_BEAM_WIDTH = 64
const DEFAULT_TOP_K = 3
export const BIGRAM_ENTRIES_PER_STATE = 10
export const DEFAULT_BIGRAM_END_PROBABILITY = 0

export type SentenceWord = {
  entry: number
  start: number
  end: number
}

export type SentenceHypothesis = {
  words: SentenceWord[]
  score: number
  text: string
  pathSegments: string[]
}

export type SentenceSearchOptions = {
  beamWidth?: number
  topK?: number
  maxExpansions?: number
  positionTopK?: number
  entriesPerState?: number
  bigram?: PinyinBigram
  bigramEndProbability?: number
}

type Node = {
  prev: Node | null
  lastId: number
  entry: number
  start: number
  end: number
  state: SearchState | null
  score: number
  text: string
}

type OpenState = {
  state: SearchState
  wordStart: number
  rank: number
}

const bigramIdCaches = new WeakMap<PinyinBigram, WeakMap<PinyinDictionary, Int32Array>>()

function bigramIdCache(bigram: PinyinBigram, dictionary: PinyinDictionary): Int32Array {
  let byDictionary = bigramIdCaches.get(bigram)
  if (!byDictionary) {
    byDictionary = new WeakMap()
    bigramIdCaches.set(bigram, byDictionary)
  }
  let cache = byDictionary.get(dictionary)
  if (!cache) {
    cache = new Int32Array(dictionary.entryCount).fill(-2)
    byDictionary.set(dictionary, cache)
  }
  return cache
}

export function wordScore(
  dictionary: PinyinDictionary,
  totalWeight: number,
  entry: number,
  state: SearchState
): number {
  return (
    Math.log(dictionary.weightOf(entry) + 1) -
    Math.log(totalWeight + 1) +
    Math.log(FUZZY_WEIGHT_FACTOR) * state.fuzzySegments -
    LOOSE_PENALTY * (state.looseSegments - state.fuzzySegments)
  )
}

export function wordPenalty(state: SearchState): number {
  return (
    Math.log(FUZZY_WEIGHT_FACTOR) * state.fuzzySegments -
    LOOSE_PENALTY * (state.looseSegments - state.fuzzySegments)
  )
}

function offer(
  list: Node[],
  keep: number,
  prev: Node,
  word: string,
  lastId: number,
  entry: number,
  start: number,
  end: number,
  state: SearchState,
  score: number
): void {
  const last = list.at(-1)
  if (list.length >= keep && last && score <= last.score) {
    return
  }
  const text = prev.text + word
  for (let index = 0; index < list.length; index += 1) {
    if (list[index].text !== text) {
      continue
    }
    if (score <= list[index].score) {
      return
    }
    list.splice(index, 1)
    break
  }
  let at = 0
  while (at < list.length && list[at].score >= score) {
    at += 1
  }
  list.splice(at, 0, { prev, lastId, entry, start, end, state, score, text })
  if (list.length > keep) {
    list.pop()
  }
}

function bestScore(nodes: readonly Node[]): number {
  return nodes.length > 0 ? nodes[0].score : 0
}

export function searchSentences(
  dictionary: PinyinDictionary,
  inventory: PinyinSyllableInventory,
  buffer: string,
  rules: readonly FuzzyRuleId[] = [],
  options: SentenceSearchOptions = {}
): { hypotheses: SentenceHypothesis[]; expansions: number } {
  const beamWidth = Math.max(1, Math.floor(options.beamWidth ?? DEFAULT_BEAM_WIDTH))
  const topK = Math.max(1, Math.floor(options.topK ?? DEFAULT_TOP_K))
  const keepPerPosition = Math.max(topK, Math.floor(options.positionTopK ?? topK))
  const entriesPerState = Math.max(
    1,
    Math.floor(
      options.entriesPerState ?? (options.bigram ? Math.max(topK, BIGRAM_ENTRIES_PER_STATE) : topK)
    )
  )
  const maxExpansions = options.maxExpansions ?? DEFAULT_MAX_EXPANSIONS
  const length = buffer.length
  if (!length || dictionary.entryCount === 0) {
    return { hypotheses: [], expansions: 0 }
  }

  const totalWeight = inventory.totalWeight
  const bigram = options.bigram
  const idCache = bigram ? bigramIdCache(bigram, dictionary) : null
  const endProbability = options.bigramEndProbability ?? DEFAULT_BIGRAM_END_PROBABILITY
  const closed: Node[][] = Array.from({ length: length + 1 }, () => [])
  closed[0] = [
    { prev: null, lastId: 0, entry: -1, start: 0, end: 0, state: null, score: 0, text: '' }
  ]
  const open: OpenState[][] = Array.from({ length: length + 1 }, () => [])
  const segmentCache = new Map<number, PinyinSegment[]>()
  let expansions = 0
  let exhausted = false

  const expand = (state: SearchState, wordStart: number, base: number): void => {
    if (state.position >= length) {
      return
    }
    let segments = segmentCache.get(state.position)
    if (!segments) {
      segments = segmentsAt(inventory, buffer, state.position, rules)
      segmentCache.set(state.position, segments)
    }
    for (const segment of segments) {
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
          open[child.position].push({
            state: child,
            wordStart,
            rank: base + Math.log(dictionary.weightOf(start) + 1)
          })
          return true
        }
      )
      if (exhausted) {
        return
      }
    }
  }

  for (let position = 0; position <= length; position += 1) {
    const states = open[position]
    if (states.length > beamWidth) {
      states.sort((a, b) => b.rank - a.rank)
      states.length = beamWidth
    }
    const arrived: Node[] = []
    for (const { state, wordStart } of states) {
      if (state.exactEnd <= state.lo) {
        continue
      }
      const stop = Math.min(state.exactEnd, state.lo + entriesPerState)
      for (let entry = state.lo; entry < stop; entry += 1) {
        const text = dictionary.textOf(entry)
        if (!bigram || !idCache) {
          const gain = wordScore(dictionary, totalWeight, entry, state)
          for (const prev of closed[wordStart]) {
            offer(
              arrived,
              keepPerPosition,
              prev,
              text,
              -1,
              entry,
              wordStart,
              position,
              state,
              prev.score + gain
            )
          }
          continue
        }
        let id = idCache[entry]
        if (id === -2) {
          id = bigram.wordId(text)
          idCache[entry] = id
        }
        const penalty = wordPenalty(state)
        const unigram = (dictionary.weightOf(entry) + 1) / (totalWeight + 1)
        const unigramGain = id < 0 ? Math.log(unigram) + penalty : 0
        const endGain =
          id >= 0 && position === length && endProbability > 0
            ? bigram.logTransition(id, PinyinBigram.END, endProbability)
            : 0
        for (const prev of closed[wordStart]) {
          const gain =
            id < 0
              ? unigramGain
              : bigram.logTransition(prev.lastId, id, unigram) + penalty + endGain
          offer(
            arrived,
            keepPerPosition,
            prev,
            text,
            id,
            entry,
            wordStart,
            position,
            state,
            prev.score + gain
          )
        }
      }
    }
    closed[position] = position === 0 ? closed[0] : arrived
    if (position >= length || exhausted) {
      continue
    }

    for (const { state, wordStart } of states) {
      expand(state, wordStart, bestScore(closed[wordStart]))
    }
    if (!exhausted && closed[position].length > 0 && buffer[position] !== "'") {
      expand(createRootState(dictionary, position), position, closed[position][0].score)
    }
  }

  const hypotheses = closed[length].slice(0, topK).map((node) => {
    const words: SentenceWord[] = []
    const pathSegments: string[] = []
    for (let current: Node | null = node; current?.state; current = current.prev) {
      words.push({ entry: current.entry, start: current.start, end: current.end })
      pathSegments.push(pathOf(buffer, current.state).join("'"))
    }
    return {
      words: words.toReversed(),
      score: node.score,
      text: node.text,
      pathSegments: pathSegments.toReversed()
    }
  })
  return { hypotheses, expansions }
}

import type { PinyinDictionary } from './pinyin-dict'
import type { SentenceHypothesis } from './pinyin-sentence'
import {
  FUZZY_WEIGHT_FACTOR,
  pathOf,
  syllableKeyOf,
  type RawCandidate,
  type SearchState
} from './pinyin-lookup-search'

const MAX_SCORED_CANDIDATES = 500

export type SmartPinyinCandidate = {
  text: string
  consume: number
  pathSegments: string[]
  sentence?: boolean
  key?: string
  parts?: { text: string; key: string }[]
  user?: boolean
}

export type ScoreAdjust = (text: string, syllableKey: string) => number

export type RankOptions = {
  sentences?: readonly SentenceHypothesis[]
  scoreAdjust?: ScoreAdjust
}

export function rankWords(
  dictionary: PinyinDictionary,
  buffer: string,
  raw: readonly RawCandidate[],
  scoreAdjust?: ScoreAdjust
): SmartPinyinCandidate[] {
  const effective = new Map<RawCandidate, number>()
  for (const candidate of raw) {
    let value = candidate.weight * FUZZY_WEIGHT_FACTOR ** candidate.state.fuzzySegments
    if (scoreAdjust) {
      value *= Math.exp(
        scoreAdjust(dictionary.textOf(candidate.entry), syllableKeyOf(dictionary, candidate.entry))
      )
    }
    effective.set(candidate, value)
  }
  const sorted = raw
    .slice()
    .sort(
      (a, b) =>
        b.state.position - a.state.position ||
        Number(a.extension) - Number(b.extension) ||
        (effective.get(b) ?? 0) - (effective.get(a) ?? 0) ||
        a.state.looseSegments - b.state.looseSegments ||
        a.entry - b.entry
    )
  const seen = new Set<string>()
  const output: SmartPinyinCandidate[] = []
  const paths = new Map<SearchState, string[]>()
  for (const candidate of sorted) {
    const text = dictionary.textOf(candidate.entry)
    if (seen.has(text)) {
      continue
    }
    seen.add(text)
    let pathSegments = paths.get(candidate.state)
    if (!pathSegments) {
      pathSegments = pathOf(buffer, candidate.state)
      paths.set(candidate.state, pathSegments)
    }
    output.push({
      text,
      consume: candidate.state.position,
      pathSegments,
      key: syllableKeyOf(dictionary, candidate.entry)
    })
    if (output.length >= MAX_SCORED_CANDIDATES) {
      break
    }
  }
  return output
}

export function scoreCandidates(
  dictionary: PinyinDictionary,
  buffer: string,
  raw: readonly RawCandidate[],
  options: RankOptions = {}
): SmartPinyinCandidate[] {
  const words = rankWords(dictionary, buffer, raw, options.scoreAdjust)
  const sentences = options.sentences
  if (!sentences || sentences.length === 0 || sentences[0].words.length < 2) {
    return words
  }
  const adjust = options.scoreAdjust
  const scored = sentences
    .filter((hypothesis) => hypothesis.words.length >= 2)
    .map((hypothesis) => {
      let boost = 0
      if (adjust) {
        boost = adjust(
          hypothesis.text,
          hypothesis.words.map((word) => syllableKeyOf(dictionary, word.entry)).join(' ')
        )
      }
      return { hypothesis, score: hypothesis.score + boost }
    })
    .sort((a, b) => b.score - a.score)
  const wordTexts = new Set(words.map((candidate) => candidate.text))
  const output: SmartPinyinCandidate[] = []
  for (const { hypothesis } of scored) {
    if (wordTexts.has(hypothesis.text)) {
      continue
    }
    const parts = hypothesis.words.map((word) => ({
      text: dictionary.textOf(word.entry),
      key: syllableKeyOf(dictionary, word.entry)
    }))
    output.push({
      text: hypothesis.text,
      consume: buffer.length,
      pathSegments: hypothesis.pathSegments,
      sentence: true,
      key: parts.map((part) => part.key).join(' '),
      parts
    })
  }
  return output.concat(words)
}

import { MAX_PINYIN_BUFFER } from './pinyin'
import type { PinyinBigram } from './pinyin-bigram'
import type { PinyinDictionary } from './pinyin-dict'
import type { PinyinLearningStore } from './pinyin-learning'
import { scoreCandidates, type ScoreAdjust, type SmartPinyinCandidate } from './pinyin-lookup-rank'
import { DEFAULT_MAX_EXPANSIONS, searchCandidates } from './pinyin-lookup-search'
import { PinyinSyllableInventory } from './pinyin-segment'
import { searchSentences } from './pinyin-sentence'
import {
  matchUserWordCandidates,
  recordCommittedUnits,
  type CommittedSegment
} from './smart-pinyin-user-words'
import type { ImeScheme, ImeSchemeOptions } from './types'
import { parseFuzzyRules, type FuzzyRuleId } from '../../../../../shared/builtin-ime/pinyin-fuzzy'

const DEFAULT_MAX_CANDIDATES = 9

export type SmartPinyinOptions = ImeSchemeOptions & {
  maxExpansions?: number
  fuzzy?: readonly FuzzyRuleId[] | string
  beamWidth?: number
  sentenceTopK?: number
  sentencePositionTopK?: number
  sentenceEntriesPerState?: number
  scoreAdjust?: ScoreAdjust
  learning?: PinyinLearningStore
  bigram?: PinyinBigram
  bigramEndProbability?: number
}

export class SmartPinyinScheme implements ImeScheme {
  readonly id = 'pinyin'
  readonly label = 'py'
  activeIndex = 0
  pageIndex = 0
  lastExpansions = 0
  lastSentenceExpansions = 0
  readonly learning: PinyinLearningStore | null
  readonly bigram: PinyinBigram | null
  private rules: readonly FuzzyRuleId[]
  private buffer = ''
  private committed: CommittedSegment[] = []
  private lastAction: 'press' | 'select' = 'press'
  private cache: { buffer: string; revision: number; candidates: SmartPinyinCandidate[] } | null =
    null
  private readonly maxCandidates: number
  private readonly maxExpansions: number
  private readonly inventory: PinyinSyllableInventory
  private readonly beamWidth: number | undefined
  private readonly sentenceTopK: number | undefined
  private readonly sentencePositionTopK: number | undefined
  private readonly sentenceEntriesPerState: number | undefined
  private readonly scoreAdjust: ScoreAdjust | undefined
  private readonly bigramEndProbability: number | undefined

  constructor(
    private readonly dictionary: PinyinDictionary,
    options?: SmartPinyinOptions
  ) {
    this.maxCandidates = Math.max(1, Math.floor(options?.maxCandidates ?? DEFAULT_MAX_CANDIDATES))
    this.maxExpansions = Math.max(1, Math.floor(options?.maxExpansions ?? DEFAULT_MAX_EXPANSIONS))
    this.inventory = PinyinSyllableInventory.of(dictionary)
    this.rules = parseFuzzyRules(options?.fuzzy ?? [])
    this.beamWidth = options?.beamWidth
    this.sentenceTopK = options?.sentenceTopK
    this.sentencePositionTopK = options?.sentencePositionTopK
    this.sentenceEntriesPerState = options?.sentenceEntriesPerState
    this.learning = options?.learning ?? null
    this.bigram = options?.bigram ?? null
    this.bigramEndProbability = options?.bigramEndProbability
    const learning = this.learning
    const custom = options?.scoreAdjust
    this.scoreAdjust =
      learning && custom
        ? (text, key) => custom(text, key) + learning.adjust(text, key)
        : learning
          ? (text, key) => learning.adjust(text, key)
          : custom
  }

  get fuzzyRules(): readonly FuzzyRuleId[] {
    return this.rules
  }

  setFuzzyRules(rules: readonly FuzzyRuleId[] | string): void {
    this.rules = parseFuzzyRules(rules)
    this.cache = null
    this.activeIndex = 0
    this.pageIndex = 0
  }

  get preedit(): string {
    return this.buffer
  }

  get committedText(): string {
    return this.committed.map((segment) => segment.text).join('')
  }

  get segmentedPreedit(): string {
    const first = this.all()[0]
    let output = this.buffer
    if (first) {
      output = first.pathSegments.join("'")
      const rest = this.buffer.slice(first.consume)
      if (rest) {
        output += `'${rest}`
      } else if (this.buffer.endsWith("'")) {
        output += "'"
      }
    }
    const committed = this.committedText
    return committed ? `${committed}'${output}` : output
  }

  get topIsSentence(): boolean {
    return this.all()[0]?.sentence === true
  }

  isComposing(): boolean {
    return this.buffer.length > 0 || this.committed.length > 0
  }

  reset(): void {
    this.cache = null
    this.buffer = ''
    this.committed = []
    this.lastAction = 'press'
    this.activeIndex = 0
    this.pageIndex = 0
  }

  commitRaw(): string | null {
    if (!this.isComposing()) {
      return null
    }
    const text = this.committedText + this.buffer
    this.reset()
    return text
  }

  accepts(key: string): boolean {
    if (!/^[a-z']$/.test(key)) {
      return false
    }
    return key !== "'" || (this.buffer.length > 0 && !this.buffer.endsWith("'"))
  }

  press(key: string): string | null {
    const normalized = key.toLowerCase()
    if (!this.accepts(normalized)) {
      return null
    }
    if (normalized !== "'" && this.letterCount() >= MAX_PINYIN_BUFFER) {
      return null
    }
    this.buffer += normalized
    this.lastAction = 'press'
    this.activeIndex = 0
    this.pageIndex = 0
    return null
  }

  backspace(): boolean {
    if (!this.buffer && this.committed.length === 0) {
      return false
    }
    if ((this.lastAction === 'select' || !this.buffer) && this.committed.length > 0) {
      const segment = this.committed.pop()
      if (segment) {
        this.buffer = segment.consumedChars + this.buffer
      }
      if (this.committed.length === 0) {
        this.lastAction = 'press'
      }
    } else {
      this.buffer = this.buffer.slice(0, -1)
    }
    this.activeIndex = 0
    this.pageIndex = 0
    return true
  }

  move(delta: number): void {
    const count = this.candidates().length
    if (count) {
      this.activeIndex = (this.activeIndex + delta + count) % count
    }
  }

  candidates(): string[] {
    const start = this.pageIndex * this.maxCandidates
    return this.all()
      .slice(start, start + this.maxCandidates)
      .map((candidate) => candidate.text)
  }

  movePage(direction: -1 | 1): boolean {
    if (direction < 0) {
      if (!this.hasPreviousPage()) {
        return false
      }
      this.pageIndex -= 1
    } else {
      if (!this.hasNextPage()) {
        return false
      }
      this.pageIndex += 1
    }
    this.activeIndex = 0
    return true
  }

  hasPreviousPage(): boolean {
    return this.pageIndex > 0
  }

  hasNextPage(): boolean {
    return this.all().length > (this.pageIndex + 1) * this.maxCandidates
  }

  select(index = this.activeIndex): string | null {
    const candidate = this.all()[this.pageIndex * this.maxCandidates + index]
    if (!candidate || index < 0 || index >= this.maxCandidates) {
      return null
    }
    this.activeIndex = 0
    this.pageIndex = 0
    if (candidate.consume >= this.buffer.length) {
      const text = this.committedText + candidate.text
      const units = [...this.committed, this.unitOf(candidate, '')]
      this.buffer = ''
      this.committed = []
      this.lastAction = 'press'
      recordCommittedUnits(this.dictionary, this.learning, units)
      return text
    }
    this.committed.push({ ...this.unitOf(candidate, this.buffer.slice(0, candidate.consume)) })
    this.buffer = this.buffer.slice(candidate.consume)
    this.lastAction = 'select'
    return null
  }

  private unitOf(candidate: SmartPinyinCandidate, consumedChars: string): CommittedSegment {
    return {
      text: candidate.text,
      consumedChars,
      key: candidate.key ?? '',
      user: candidate.user === true,
      parts: candidate.parts
    }
  }

  private letterCount(): number {
    let count = 0
    for (const char of this.buffer) {
      if (char !== "'") {
        count += 1
      }
    }
    return count
  }

  private all(): SmartPinyinCandidate[] {
    if (!this.buffer) {
      return []
    }
    const revision = this.learning?.revision ?? 0
    if (this.cache?.buffer === this.buffer && this.cache.revision === revision) {
      return this.cache.candidates
    }
    const { raw, expansions } = searchCandidates(
      this.dictionary,
      this.inventory,
      this.buffer,
      this.maxExpansions,
      this.rules
    )
    const sentence = searchSentences(this.dictionary, this.inventory, this.buffer, this.rules, {
      beamWidth: this.beamWidth,
      topK: this.sentenceTopK,
      positionTopK: this.sentencePositionTopK,
      entriesPerState: this.sentenceEntriesPerState,
      maxExpansions: this.maxExpansions,
      bigram: this.bigram ?? undefined,
      bigramEndProbability: this.bigramEndProbability
    })
    this.lastExpansions = expansions + sentence.expansions
    this.lastSentenceExpansions = sentence.expansions
    let candidates = scoreCandidates(this.dictionary, this.buffer, raw, {
      sentences: sentence.hypotheses,
      scoreAdjust: this.scoreAdjust
    })
    const userWords = matchUserWordCandidates(
      this.dictionary,
      this.inventory,
      this.learning,
      this.buffer,
      this.rules
    )
    if (userWords.length > 0) {
      const full = this.buffer.length
      const dictionaryTexts = new Set(
        candidates
          .filter((candidate) => candidate.consume >= full && !candidate.sentence)
          .map((candidate) => candidate.text)
      )
      const added = userWords.filter((word) => !dictionaryTexts.has(word.text))
      const addedTexts = new Set(added.map((word) => word.text))
      candidates = added.concat(
        candidates.filter((candidate) => !(candidate.sentence && addedTexts.has(candidate.text)))
      )
    }
    this.cache = { buffer: this.buffer, revision, candidates }
    return candidates
  }
}

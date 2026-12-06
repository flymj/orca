export const PINYIN_LEARNING_SCHEMA = 'aerie.pinyin-learning.v1'
export const LEARNING_BASE = 2
export const LEARNING_SLOPE = 1

const DEFAULT_MAX_RECORDS = 5000
const DEFAULT_MAX_WORDS = 2000

export type LearningRecord = {
  key: string
  text: string
  count: number
  last: number
}

export type LearningSnapshot = {
  schema: typeof PINYIN_LEARNING_SCHEMA
  dictionary: string
  records: LearningRecord[]
  words: LearningRecord[]
}

export type PinyinLearningOptions = {
  dictionary: string
  maxRecords?: number
  maxWords?: number
  now?: () => number
}

function idOf(key: string, text: string): string {
  return `${key}\t${text}`
}

function compareRecords(a: LearningRecord, b: LearningRecord): number {
  if (a.key !== b.key) {
    return a.key < b.key ? -1 : 1
  }
  if (a.text !== b.text) {
    return a.text < b.text ? -1 : 1
  }
  return 0
}

function parseRecords(value: unknown): LearningRecord[] {
  if (!Array.isArray(value)) {
    return []
  }
  const output: LearningRecord[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const { key, text, count, last } = item as Record<string, unknown>
    if (typeof key !== 'string' || typeof text !== 'string' || key === '' || text === '') {
      continue
    }
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) {
      continue
    }
    if (typeof last !== 'number' || !Number.isFinite(last)) {
      continue
    }
    output.push({ key, text, count: Math.floor(count), last })
  }
  return output
}

function byUsage(a: LearningRecord, b: LearningRecord): number {
  return b.count - a.count || b.last - a.last || compareRecords(a, b)
}

export class PinyinLearningStore {
  readonly dictionary: string
  revision = 0
  private readonly records = new Map<string, LearningRecord>()
  private readonly words = new Map<string, LearningRecord>()
  private readonly maxRecords: number
  private readonly maxWords: number
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()

  constructor(options: PinyinLearningOptions) {
    this.dictionary = options.dictionary
    this.maxRecords = Math.max(1, Math.floor(options.maxRecords ?? DEFAULT_MAX_RECORDS))
    this.maxWords = Math.max(1, Math.floor(options.maxWords ?? DEFAULT_MAX_WORDS))
    this.now = options.now ?? (() => Date.now())
  }

  static fromJSON(value: unknown, options: PinyinLearningOptions): PinyinLearningStore {
    const store = new PinyinLearningStore(options)
    if (!value || typeof value !== 'object') {
      return store
    }
    const snapshot = value as Record<string, unknown>
    if (snapshot.schema !== PINYIN_LEARNING_SCHEMA || snapshot.dictionary !== options.dictionary) {
      return store
    }
    store.load(store.records, parseRecords(snapshot.records), store.maxRecords)
    store.load(store.words, parseRecords(snapshot.words), store.maxWords)
    return store
  }

  get size(): number {
    return this.records.size + this.words.size
  }

  toJSON(): LearningSnapshot {
    return {
      schema: PINYIN_LEARNING_SCHEMA,
      dictionary: this.dictionary,
      records: [...this.records.values()].sort(compareRecords).map((record) => ({ ...record })),
      words: [...this.words.values()].sort(compareRecords).map((record) => ({ ...record }))
    }
  }

  recordSelection(key: string, text: string): void {
    if (!key || !text) {
      return
    }
    this.bump(this.records, this.maxRecords, key, text)
    this.changed()
  }

  recordWord(key: string, text: string): void {
    if (!key || !text) {
      return
    }
    this.bump(this.words, this.maxWords, key, text)
    this.changed()
  }

  adjust(text: string, key: string): number {
    const id = idOf(key, text)
    const count = Math.max(this.records.get(id)?.count ?? 0, this.words.get(id)?.count ?? 0)
    return count > 0 ? LEARNING_BASE + LEARNING_SLOPE * Math.log(1 + count) : 0
  }

  wordsFor(key: string): LearningRecord[] {
    const output: LearningRecord[] = []
    for (const record of this.words.values()) {
      if (record.key === key) {
        output.push({ ...record })
      }
    }
    return output.sort(byUsage)
  }

  allWords(): LearningRecord[] {
    return [...this.words.values()].map((record) => ({ ...record })).sort(byUsage)
  }

  clear(): void {
    this.records.clear()
    this.words.clear()
    this.changed()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private bump(map: Map<string, LearningRecord>, limit: number, key: string, text: string): void {
    const id = idOf(key, text)
    const previous = map.get(id)
    map.delete(id)
    map.set(id, { key, text, count: (previous?.count ?? 0) + 1, last: this.now() })
    this.evict(map, limit)
  }

  private evict(map: Map<string, LearningRecord>, limit: number): void {
    while (map.size > limit) {
      let oldestId: string | undefined
      let oldest = Number.POSITIVE_INFINITY
      for (const [id, record] of map) {
        if (record.last < oldest) {
          oldest = record.last
          oldestId = id
        }
      }
      if (oldestId === undefined) {
        return
      }
      map.delete(oldestId)
    }
  }

  private load(map: Map<string, LearningRecord>, records: LearningRecord[], limit: number): void {
    for (const record of records.sort((a, b) => a.last - b.last)) {
      map.set(idOf(record.key, record.text), record)
    }
    this.evict(map, limit)
  }

  private changed(): void {
    this.revision += 1
    for (const listener of Array.from(this.listeners)) {
      listener()
    }
  }
}

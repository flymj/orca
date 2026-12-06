import { PinyinLearningStore } from './core/pinyin-learning'

export type ImeLearningStorage = {
  load: (dictionary: string) => Promise<unknown | null>
  save: (dictionary: string, snapshot: unknown) => Promise<void>
  clear: (dictionary: string) => Promise<void>
}

const DB_NAME = 'orca-ime'
const STORE_NAME = 'learning'

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function createIndexedDbLearningStorage(): ImeLearningStorage | null {
  let factory: IDBFactory | undefined
  try {
    factory = typeof indexedDB === 'undefined' ? undefined : indexedDB
  } catch {
    factory = undefined
  }
  if (!factory) {
    return null
  }
  const idb = factory
  let opened: Promise<IDBDatabase> | null = null
  const open = (): Promise<IDBDatabase> => {
    if (!opened) {
      opened = new Promise<IDBDatabase>((resolve, reject) => {
        const req = idb.open(DB_NAME, 1)
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE_NAME)) {
            req.result.createObjectStore(STORE_NAME)
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
        req.onblocked = () => reject(new Error('indexedDB open blocked'))
      })
      opened.catch(() => {
        opened = null
      })
    }
    return opened
  }
  const run = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> => {
    const db = await open()
    const tx = db.transaction(STORE_NAME, mode)
    return idbRequest(work(tx.objectStore(STORE_NAME)))
  }
  return {
    async load(dictionary) {
      try {
        const value = await run('readonly', (store) => store.get(dictionary))
        return value ?? null
      } catch {
        return null
      }
    },
    async save(dictionary, snapshot) {
      try {
        await run('readwrite', (store) => store.put(snapshot, dictionary))
      } catch {
        // Best effort persistence.
      }
    },
    async clear(dictionary) {
      try {
        await run('readwrite', (store) => store.delete(dictionary))
      } catch {
        // Best effort persistence.
      }
    }
  }
}

let storageOverride: ImeLearningStorage | null = null
let defaultStorage: ImeLearningStorage | null | undefined

export function setLearningStorageForTests(storage: ImeLearningStorage | null): void {
  storageOverride = storage
}

export function resolveLearningStorage(): ImeLearningStorage | null {
  if (storageOverride) {
    return storageOverride
  }
  if (defaultStorage === undefined) {
    defaultStorage = createIndexedDbLearningStorage()
  }
  return defaultStorage
}

export const PINYIN_LEARNING_ENABLED_KEY = 'orca.builtin-ime.pinyin-learning.v1'

export function readPinyinLearningEnabled(): boolean {
  try {
    return window.localStorage.getItem(PINYIN_LEARNING_ENABLED_KEY) !== 'off'
  } catch {
    return true
  }
}

export type PinyinLearningEvent = { type: 'enabled'; enabled: boolean } | { type: 'clear' }

const listeners = new Set<(event: PinyinLearningEvent) => void>()

export function subscribePinyinLearning(
  listener: (event: PinyinLearningEvent) => void
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(event: PinyinLearningEvent): void {
  for (const listener of Array.from(listeners)) {
    listener(event)
  }
}

export function writePinyinLearningEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PINYIN_LEARNING_ENABLED_KEY, enabled ? 'on' : 'off')
  } catch {
    // Best effort: the choice still applies for this session.
  }
  publish({ type: 'enabled', enabled })
}

export function requestClearPinyinLearning(): void {
  publish({ type: 'clear' })
}

type DebouncedSaver = {
  schedule: (snapshot: unknown | (() => unknown)) => void
  flush: () => Promise<void>
  cancel: () => void
}

function createDebouncedSaver(
  storage: ImeLearningStorage,
  dictionary: string,
  delayMs = 500
): DebouncedSaver {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: { snapshot: unknown | (() => unknown) } | null = null
  const run = async (): Promise<void> => {
    timer = null
    const job = pending
    pending = null
    if (!job) {
      return
    }
    try {
      const value =
        typeof job.snapshot === 'function' ? (job.snapshot as () => unknown)() : job.snapshot
      await storage.save(dictionary, value)
    } catch {
      // Best effort persistence.
    }
  }
  return {
    schedule(snapshot) {
      pending = { snapshot }
      if (timer === null) {
        timer = setTimeout(() => void run(), delayMs)
      }
    },
    async flush() {
      if (timer !== null) {
        clearTimeout(timer)
      }
      await run()
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer)
      }
      timer = null
      pending = null
    }
  }
}

export type PinyinLearningBinding = {
  readonly store: PinyinLearningStore
  clear: () => Promise<void>
  dispose: () => Promise<void>
}

export async function openPinyinLearning(
  dictionary: string,
  storage: ImeLearningStorage | null
): Promise<PinyinLearningBinding> {
  let json: unknown = null
  try {
    json = storage ? await storage.load(dictionary) : null
  } catch {
    json = null
  }
  const store = PinyinLearningStore.fromJSON(json, { dictionary })
  const saver = storage ? createDebouncedSaver(storage, dictionary, 500) : null
  const unsubscribe = saver ? store.subscribe(() => saver.schedule(() => store.toJSON())) : () => {}
  return {
    store,
    async clear() {
      saver?.cancel()
      store.clear()
      saver?.cancel()
      await storage?.clear(dictionary)
    },
    async dispose() {
      unsubscribe()
      await saver?.flush()
    }
  }
}

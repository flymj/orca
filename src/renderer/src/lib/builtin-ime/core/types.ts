export type ImeIndexLookup = {
  get: (code: string) => readonly string[] | undefined
}

export type ImeIndex = {
  map: ImeIndexLookup
  sortedCodes: string[]
}

export type ImeIndexFormat = {
  /** Longest code accepted by the dictionary (wubi86: 4, pinyin words: 24). */
  maxCodeLength: number
  /** Last valid code char code; 121 = "y" (wubi86 has no z), 122 = "z". */
  lastCodeCharCode: number
}

export type ImeSchemeOptions = {
  maxCandidates?: number
}

export type ImeScheme = {
  readonly id: string
  readonly label: string
  readonly preedit: string
  readonly segmentedPreedit?: string
  readonly committedText?: string
  activeIndex: number
  readonly pageIndex?: number
  isComposing: () => boolean
  reset: () => void
  accepts: (key: string) => boolean
  press: (key: string) => string | null
  backspace: () => boolean
  move: (delta: number) => void
  movePage?: (direction: -1 | 1) => boolean
  hasPreviousPage?: () => boolean
  hasNextPage?: () => boolean
  candidates: () => string[]
  select: (index?: number) => string | null
  commitRaw?: () => string | null
}

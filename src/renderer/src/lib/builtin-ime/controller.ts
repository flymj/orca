import type { BuiltinImeSchemeId } from '../../../../shared/builtin-ime/builtin-ime-contract'
import type { ImeScheme } from './core/types'
import {
  isCycleChord,
  isPowerChord,
  isSchemeChord,
  pageDirection,
  type WebImeKey
} from './controller-chords'
import {
  buildWebImeSnapshot,
  feedSchemeKey,
  type WebImeContext,
  type WebImeKeyResult,
  type WebImeSnapshot
} from './controller-snapshot'
import type { WebImeMode } from './mode-storage'

export type { WebImeContext, WebImeKey, WebImeKeyResult, WebImeSnapshot }

export type WebImeControllerOptions = {
  onChange?: (snapshot: WebImeSnapshot) => void
  shouldStartComposition?: (text: string, caret: number) => boolean
}

export class WebImeController {
  private scheme: ImeScheme | null = null
  private active = false
  private order: BuiltinImeSchemeId[] = []
  private schemeId: BuiltinImeSchemeId | null = null
  private latin = false
  private lastSchemeId: BuiltinImeSchemeId | null = null
  private armedOnce = false

  constructor(private readonly options: WebImeControllerOptions = {}) {}

  get hasScheme(): boolean {
    return this.scheme !== null
  }

  get isActive(): boolean {
    return this.active
  }

  setScheme(scheme: ImeScheme | null): void {
    const previous = this.scheme
    this.scheme = scheme
    if (!scheme) {
      previous?.reset()
    }
    this.emit()
  }

  arm(
    order: readonly BuiltinImeSchemeId[],
    startActive: boolean,
    remembered: WebImeMode | null = null
  ): void {
    this.armedOnce = true
    const earlyToggle = this.active && this.schemeId === null && order.length > 0
    this.order = [...order]
    const restorable =
      remembered !== null && (remembered.scheme === null || order.includes(remembered.scheme))
    if (!earlyToggle && restorable) {
      this.scheme?.reset()
      this.scheme = null
      this.schemeId = remembered.scheme
      this.active = this.schemeId !== null
      this.latin = this.active && remembered.latin
    } else if (!earlyToggle) {
      this.scheme?.reset()
      this.scheme = null
      this.schemeId = startActive ? (this.order[0] ?? null) : null
      this.active = this.schemeId !== null
    } else {
      this.schemeId = this.order[0] ?? null
      this.active = this.schemeId !== null
    }
    this.emit()
  }

  disarm(): void {
    this.scheme?.reset()
    this.scheme = null
    this.order = []
    this.schemeId = null
    this.lastSchemeId = null
    this.active = false
    this.latin = false
    this.armedOnce = false
    this.emit()
  }

  get mode(): WebImeMode {
    return { scheme: this.active ? this.schemeId : null, latin: this.active && this.latin }
  }

  toggle(): boolean {
    this.active = !this.active
    this.latin = false
    if (!this.active) {
      this.scheme?.reset()
    }
    this.emit()
    return this.active
  }

  toggleLatin(): boolean {
    if (!this.active) {
      return false
    }
    this.latin = !this.latin
    if (this.latin) {
      this.scheme?.reset()
    }
    this.emit()
    return true
  }

  selectCandidate(index: number): string | undefined {
    const scheme = this.scheme
    if (!this.active || this.latin || !scheme?.isComposing()) {
      return undefined
    }
    const commit = scheme.select(index) ?? undefined
    this.emit()
    return commit
  }

  movePage(direction: -1 | 1): void {
    const scheme = this.scheme
    if (!this.active || this.latin || !scheme?.isComposing()) {
      return
    }
    scheme.movePage?.(direction)
    this.emit()
  }

  private power(): void {
    this.scheme?.reset()
    this.latin = false
    if (this.active) {
      this.lastSchemeId = this.schemeId
      this.scheme = null
      this.schemeId = null
      this.active = false
    } else {
      const resume =
        this.lastSchemeId && this.order.includes(this.lastSchemeId) ? this.lastSchemeId : null
      this.schemeId = resume ?? this.order[0] ?? null
      this.active = this.schemeId !== null
      this.scheme = null
    }
    this.emit()
  }

  private switchScheme(): void {
    const index = this.active && this.schemeId !== null ? this.order.indexOf(this.schemeId) : -1
    const next = index < 0 ? this.order[0] : this.order[(index + 1) % this.order.length]
    this.scheme?.reset()
    if (next !== this.schemeId) {
      this.scheme = null
    }
    this.schemeId = next ?? null
    this.active = this.schemeId !== null
    this.latin = false
    this.emit()
  }

  cycle(): void {
    if (this.schemeId !== null) {
      this.lastSchemeId = this.schemeId
    }
    const index = this.schemeId === null ? -1 : this.order.indexOf(this.schemeId)
    const next = this.order[index + 1] ?? null
    this.scheme?.reset()
    this.scheme = null
    this.schemeId = next
    this.active = next !== null
    this.latin = false
    this.emit()
  }

  refresh(): void {
    this.emit()
  }

  reset(): void {
    this.scheme?.reset()
    this.emit()
  }

  snapshot(): WebImeSnapshot {
    return buildWebImeSnapshot(this.active, this.latin, this.schemeId, this.scheme)
  }

  feedKey(key: WebImeKey, context: WebImeContext): WebImeKeyResult {
    if (isPowerChord(key) || isSchemeChord(key)) {
      if (key.repeat) {
        return { handled: true }
      }
      if (this.order.length > 0) {
        if (isPowerChord(key)) {
          this.power()
        } else {
          this.switchScheme()
        }
        return { handled: true }
      }
      if (this.armedOnce) {
        return { handled: false }
      }
      this.toggle()
      return { handled: true }
    }
    if (isCycleChord(key)) {
      if (this.armedOnce && this.order.length === 0) {
        return { handled: false }
      }
      if (key.repeat) {
        return { handled: true }
      }
      if (this.order.length > 0) {
        this.cycle()
      } else {
        this.toggle()
      }
      return { handled: true }
    }
    const scheme = this.scheme
    const paging = pageDirection(key)
    if (paging !== null && this.active && scheme && !this.latin && scheme.isComposing()) {
      scheme.movePage?.(paging)
      this.emit()
      return { handled: true }
    }
    if (key.isComposing || key.keyCode === 229) {
      return { handled: false }
    }
    if (!this.active || !scheme || this.latin) {
      return { handled: false }
    }
    if (key.ctrlKey || key.metaKey || key.altKey) {
      return { handled: false }
    }
    if (context.compositionAllowed === false) {
      if (scheme.isComposing()) {
        scheme.reset()
        this.emit()
      }
      return { handled: false }
    }
    return feedSchemeKey(key, scheme, context, this.options.shouldStartComposition, () =>
      this.emit()
    )
  }

  private emit(): void {
    this.options.onChange?.(this.snapshot())
  }
}

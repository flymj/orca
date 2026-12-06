import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import type { WebImeController } from './controller'
import { editableTarget, readEditableContext } from './editable-target'
import type { TextInserter } from './insert-text'

export { editableTarget }

/**
 * Window-first capture adapter covering inputs, textareas, contenteditable composers,
 * Monaco Editor, and xterm.js terminals. Unhandled keys propagate untouched to Orca shortcuts.
 */
export class WebImeAdapter {
  private shiftBare = false
  private chordSeen = false
  private usesAppRouter = false

  constructor(
    private readonly doc: Document,
    private readonly controller: WebImeController,
    private readonly inserter: TextInserter
  ) {}

  attach(): void {
    // Register first on Orca's window capture router so composing keys and IME chords win over pane/global shortcuts.
    if (typeof window !== 'undefined' && this.doc === document) {
      addAppKeyListener('keydown', this.onKeyDown, { first: true })
      addAppKeyListener('keyup', this.onKeyUp, { first: true })
      this.usesAppRouter = true
    } else {
      this.doc.addEventListener('keydown', this.onKeyDown, true)
      this.doc.addEventListener('keyup', this.onKeyUp, true)
      this.usesAppRouter = false
    }
    this.doc.addEventListener('beforeinput', this.onBeforeInput, true)
    this.doc.addEventListener('paste', this.onExternalText, true)
    this.doc.addEventListener('compositionstart', this.onExternalText, true)
    this.doc.addEventListener('pointerdown', this.onCancelBareShift, true)
    this.doc.addEventListener('mousedown', this.onCancelBareShift, true)
    this.doc.addEventListener('blur', this.onCancelBareShift, true)
  }

  detach(): void {
    if (this.usesAppRouter) {
      removeAppKeyListener('keydown', this.onKeyDown)
      removeAppKeyListener('keyup', this.onKeyUp)
      this.usesAppRouter = false
    } else {
      this.doc.removeEventListener('keydown', this.onKeyDown, true)
      this.doc.removeEventListener('keyup', this.onKeyUp, true)
    }
    this.doc.removeEventListener('beforeinput', this.onBeforeInput, true)
    this.doc.removeEventListener('paste', this.onExternalText, true)
    this.doc.removeEventListener('compositionstart', this.onExternalText, true)
    this.doc.removeEventListener('pointerdown', this.onCancelBareShift, true)
    this.doc.removeEventListener('mousedown', this.onCancelBareShift, true)
    this.doc.removeEventListener('blur', this.onCancelBareShift, true)
  }

  private onCancelBareShift = (): void => {
    this.shiftBare = false
  }

  private onExternalText = (): void => {
    this.shiftBare = false
    this.controller.reset()
  }

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space' || event.key === ' ' || event.key === '\u00a0') {
      this.chordSeen = false
    }
    if (event.key !== 'Shift' || !this.shiftBare) {
      return
    }
    this.shiftBare = false
    if (!editableTarget(this.doc) || !this.controller.toggleLatin()) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
  }

  private onBeforeInput = (event: InputEvent): void => {
    // Linux delivers Ctrl+Shift+Space as a non-breaking space and may skip keydown.
    if (event.data !== '\u00a0' || this.chordSeen) {
      return
    }
    const target = editableTarget(this.doc)
    const context = readEditableContext(target)
    const result = this.controller.feedKey(
      {
        key: '\u00a0',
        ctrlKey: true,
        shiftKey: true,
        metaKey: false,
        altKey: false,
        isComposing: false,
        keyCode: 160
      },
      { ...context, compositionAllowed: target !== null }
    )
    if (!result.handled) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const target = editableTarget(this.doc)
    if (event.isComposing || !target) {
      this.shiftBare = false
      return
    }
    if (event.key === 'Shift' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      if (!event.repeat) {
        this.shiftBare = true
      }
      return
    }
    this.shiftBare = false
    const context = readEditableContext(target)
    const result = this.controller.feedKey(
      {
        key: event.key,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        keyCode: event.keyCode,
        code: event.code,
        repeat: event.repeat
      },
      { ...context, compositionAllowed: true }
    )
    if (!result.handled) {
      return
    }
    if (
      event.ctrlKey &&
      event.shiftKey &&
      (event.key === ' ' ||
        event.key === '\u00a0' ||
        event.code === 'Space' ||
        event.keyCode === 32 ||
        event.keyCode === 160)
    ) {
      this.chordSeen = true
    }
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    if (result.commit) {
      this.inserter(target, result.commit)
    }
  }
}

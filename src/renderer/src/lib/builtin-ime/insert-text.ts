import { isTerminalHelperTextarea, type EditableTarget } from './editable-target'

export type TextInserter = (target: EditableTarget, text: string) => void

function dispatchSyntheticInsertInput(target: EventTarget, text: string, composed: boolean): void {
  const event = new InputEvent('input', {
    bubbles: true,
    composed,
    inputType: 'insertText',
    data: text
  })
  // happy-dom strips InputEventInit fields; define them if missing so xterm/listeners see them.
  if (event.inputType !== 'insertText') {
    Object.defineProperty(event, 'inputType', { value: 'insertText' })
  }
  if (event.data !== text) {
    Object.defineProperty(event, 'data', { value: text })
  }
  if (event.composed !== composed) {
    Object.defineProperty(event, 'composed', { value: composed })
  }
  target.dispatchEvent(event)
}

function insertIntoContentEditable(target: HTMLElement, text: string): void {
  target.focus()
  const doc = target.ownerDocument
  if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) {
    return
  }
  const selection = doc.defaultView?.getSelection?.()
  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0)
    if (target.contains(range.startContainer)) {
      range.deleteContents()
      const node = doc.createTextNode(text)
      range.insertNode(node)
      range.setStartAfter(node)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      dispatchSyntheticInsertInput(target, text, true)
      return
    }
  }
  target.append(doc.createTextNode(text))
  dispatchSyntheticInsertInput(target, text, true)
}

/**
 * Inserts committed candidates across xterm.js terminals, TipTap/contenteditable editors,
 * Monaco Editor, and controlled React inputs/textareas.
 */
export const defaultTextInserter: TextInserter = (target, text) => {
  if (isTerminalHelperTextarea(target)) {
    target.focus()
    // Keep xterm's helper field clear; composed:false guarantees xterm's _inputEvent forwards once even if a prior key set _keyDownSeen.
    target.value = ''
    dispatchSyntheticInsertInput(target, text, false)
    return
  }
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    target.focus()
    const doc = target.ownerDocument
    if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) {
      return
    }
    const start = target.selectionStart ?? target.value.length
    const end = target.selectionEnd ?? start
    const next = `${target.value.slice(0, start)}${text}${target.value.slice(end)}`
    const prototype =
      target instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
    if (setter) {
      setter.call(target, next)
    } else {
      target.value = next
    }
    const caret = start + text.length
    target.setSelectionRange(caret, caret)
    dispatchSyntheticInsertInput(target, text, true)
    return
  }
  insertIntoContentEditable(target, text)
}

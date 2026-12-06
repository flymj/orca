export type EditableTarget = HTMLTextAreaElement | HTMLInputElement | HTMLElement

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', ''])

export function isTerminalHelperTextarea(element: Element): element is HTMLTextAreaElement {
  return (
    element instanceof HTMLTextAreaElement && element.classList.contains('xterm-helper-textarea')
  )
}

export function isMonacoEditorTextarea(element: Element): element is HTMLTextAreaElement {
  return (
    element instanceof HTMLTextAreaElement &&
    (element.classList.contains('inputarea') || element.closest('.monaco-editor') !== null)
  )
}

function isEditableContentElement(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement)) {
    return false
  }
  const attr = element.getAttribute('contenteditable')
  if (attr === 'false') {
    return false
  }
  return element.isContentEditable || attr === '' || attr === 'true' || attr === 'plaintext-only'
}

export function editableTarget(doc: Document): EditableTarget | null {
  const element = doc.activeElement
  if (!element || !(element instanceof HTMLElement)) {
    return null
  }
  if (
    element.closest(
      '[data-web-wubi="off"], [data-builtin-ime="off"], [data-shortcut-recorder-active]'
    )
  ) {
    return null
  }
  if (element instanceof HTMLTextAreaElement) {
    if (element.disabled || element.readOnly) {
      return null
    }
    return element
  }
  if (element instanceof HTMLInputElement) {
    if (!TEXT_INPUT_TYPES.has(element.type) || element.disabled || element.readOnly) {
      return null
    }
    return element
  }
  if (isEditableContentElement(element)) {
    if (element.getAttribute('aria-disabled') === 'true') {
      return null
    }
    return element
  }
  return null
}

export function readEditableContext(target: EditableTarget | null): {
  text: string
  caret: number
} {
  if (!target || isTerminalHelperTextarea(target)) {
    return { text: '', caret: 0 }
  }
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    return {
      text: target.value,
      caret: target.selectionStart ?? target.value.length
    }
  }
  const doc = target.ownerDocument
  const selection = doc.defaultView?.getSelection?.()
  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0)
    if (target.contains(range.startContainer)) {
      try {
        const prefix = doc.createRange()
        prefix.selectNodeContents(target)
        prefix.setEnd(range.startContainer, range.startOffset)
        const text = prefix.toString()
        return { text, caret: text.length }
      } catch {
        // Fall through to full text content.
      }
    }
  }
  const fallbackText = target.textContent ?? ''
  return { text: fallbackText, caret: fallbackText.length }
}

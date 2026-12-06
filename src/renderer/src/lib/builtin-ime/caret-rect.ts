import {
  isMonacoEditorTextarea,
  isTerminalHelperTextarea,
  type EditableTarget
} from './editable-target'
import type { Rect } from './panel-position'

const MIRROR_PROPERTIES = [
  'direction',
  'boxSizing',
  'width',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing'
] as const

function terminalCaretRect(textarea: HTMLTextAreaElement): Rect {
  const screen = textarea.closest('.xterm-screen') ?? textarea.closest('.xterm')
  const screenRect = screen?.getBoundingClientRect()
  const rect = textarea.getBoundingClientRect()
  if (screenRect && screenRect.width > 0 && screenRect.height > 0) {
    const inside =
      rect.left >= screenRect.left - 4 &&
      rect.left <= screenRect.right &&
      rect.top >= screenRect.top - 4 &&
      rect.top <= screenRect.bottom
    if (inside) {
      const height = Math.max(rect.height, 18)
      return {
        top: rect.top,
        bottom: rect.top + height,
        left: rect.left,
        right: rect.left + Math.max(rect.width, 8)
      }
    }
    const bottom = Math.max(screenRect.top + 24, screenRect.bottom - 8)
    return {
      top: bottom - 20,
      bottom,
      left: screenRect.left + 12,
      right: screenRect.left + 20
    }
  }
  const height = Math.max(rect.height, 18)
  return {
    top: Math.max(8, rect.top),
    bottom: Math.max(8, rect.top) + height,
    left: Math.max(8, rect.left),
    right: Math.max(8, rect.left) + 8
  }
}

function monacoCaretRect(textarea: HTMLTextAreaElement): Rect {
  const editor = textarea.closest('.monaco-editor')
  const cursor = editor?.querySelector<HTMLElement>('.cursors-layer .cursor')
  const cursorRect = cursor?.getBoundingClientRect()
  if (cursorRect && (cursorRect.width > 0 || cursorRect.height > 0)) {
    const height = Math.max(cursorRect.height, 16)
    return {
      top: cursorRect.top,
      bottom: cursorRect.top + height,
      left: cursorRect.left,
      right: cursorRect.left + Math.max(cursorRect.width, 2)
    }
  }
  const rect = textarea.getBoundingClientRect()
  const height = Math.max(rect.height, 18)
  return { top: rect.top, bottom: rect.top + height, left: rect.left, right: rect.left + 2 }
}

function contentEditableCaretRect(element: HTMLElement): Rect {
  const selection = element.ownerDocument.defaultView?.getSelection?.()
  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0).cloneRange()
    range.collapse(true)
    const clientRect = range.getClientRects()[0] ?? range.getBoundingClientRect()
    if (clientRect && (clientRect.width > 0 || clientRect.height > 0)) {
      return {
        top: clientRect.top,
        bottom: clientRect.bottom,
        left: clientRect.left,
        right: clientRect.right
      }
    }
    const container =
      range.startContainer instanceof HTMLElement
        ? range.startContainer
        : range.startContainer.parentElement
    const containerRect = container?.getBoundingClientRect()
    if (containerRect && containerRect.height > 0) {
      const height = Math.min(containerRect.height, 24)
      return {
        top: containerRect.top,
        bottom: containerRect.top + height,
        left: containerRect.left,
        right: containerRect.left + 2
      }
    }
  }
  const host = element.getBoundingClientRect()
  const height = Math.min(Math.max(host.height, 18), 24)
  return { top: host.top, bottom: host.top + height, left: host.left, right: host.left + 2 }
}

/** Viewport rect of the caret inside any supported editable target. */
export function caretRect(element: EditableTarget): Rect {
  if (isTerminalHelperTextarea(element)) {
    return terminalCaretRect(element)
  }
  if (isMonacoEditorTextarea(element)) {
    return monacoCaretRect(element)
  }
  if (!(element instanceof HTMLTextAreaElement) && !(element instanceof HTMLInputElement)) {
    return contentEditableCaretRect(element)
  }
  const host = element.getBoundingClientRect()
  const start = element.selectionStart ?? element.value.length
  const computed = getComputedStyle(element)
  const mirror = document.createElement('div')
  const style = mirror.style
  style.position = 'absolute'
  style.visibility = 'hidden'
  style.whiteSpace = element instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre'
  style.wordWrap = 'break-word'
  style.top = '0'
  style.left = '0'
  for (const property of MIRROR_PROPERTIES) {
    style[property] = computed[property]
  }
  style.width = `${element.offsetWidth}px`
  mirror.textContent = element.value.slice(0, start)
  const mark = document.createElement('span')
  mark.textContent = element.value.slice(start, start + 1) || '\u200b'
  mirror.append(mark)
  document.body.append(mirror)
  const origin = mirror.getBoundingClientRect()
  const markRect = mark.getBoundingClientRect()
  mirror.remove()
  const top = host.top + (markRect.top - origin.top) - element.scrollTop
  const left = host.left + (markRect.left - origin.left) - element.scrollLeft
  const height = markRect.height || Number.parseFloat(computed.lineHeight) || 16
  return { top, bottom: top + height, left, right: left + Math.max(markRect.width, 1) }
}

const HINT_HEIGHT = 28
const HINT_ESTIMATED_WIDTH = 280
const HINT_GAP = 6

export function imeAnchorElement(target: HTMLElement): HTMLElement {
  const explicit = target.closest('[data-web-ime-anchor], .native-chat-composer-card')
  if (explicit instanceof HTMLElement) {
    return explicit
  }
  if (isTerminalHelperTextarea(target)) {
    const screen = target.closest('.xterm-screen') ?? target.closest('.xterm')
    if (screen instanceof HTMLElement) {
      return screen
    }
  }
  if (isMonacoEditorTextarea(target)) {
    const editor = target.closest('.monaco-editor')
    if (editor instanceof HTMLElement) {
      return editor
    }
  }
  return target
}

/** Places the floating hint pill beside the focused editor without clipping past the viewport. */
export function placeHintBar(
  target: HTMLElement,
  viewport: { width: number; height: number }
): { left: number; top: number } {
  const rect = imeAnchorElement(target).getBoundingClientRect()
  const clampedLeft = Math.max(
    HINT_GAP,
    Math.min(rect.left, viewport.width - HINT_ESTIMATED_WIDTH - HINT_GAP)
  )
  if (rect.bottom + HINT_GAP + HINT_HEIGHT <= viewport.height) {
    return { left: clampedLeft, top: rect.bottom + 4 }
  }
  // Bottom-docked composers (e.g. Native Chat): sit cleanly above the composer card.
  if (rect.height < 260 && rect.top >= HINT_HEIGHT + HINT_GAP) {
    return { left: clampedLeft, top: rect.top - HINT_HEIGHT - 4 }
  }
  // Full-height terminals and code editors: sit cleanly at bottom-right inside the pane.
  const rightAlignedLeft = Math.max(
    HINT_GAP,
    Math.min(
      rect.right - HINT_ESTIMATED_WIDTH - HINT_GAP,
      viewport.width - HINT_ESTIMATED_WIDTH - HINT_GAP
    )
  )
  const insideBottomTop = Math.max(
    HINT_GAP,
    Math.min(rect.bottom, viewport.height) - HINT_HEIGHT - HINT_GAP
  )
  return { left: rightAlignedLeft, top: insideBottomTop }
}

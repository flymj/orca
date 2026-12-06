export type WebImeKey = {
  key: string
  ctrlKey: boolean
  shiftKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
  keyCode: number
  code?: string
  repeat?: boolean
}

function isSpace(key: WebImeKey): boolean {
  return (
    key.key === ' ' ||
    key.key === '\u00a0' ||
    key.key === 'Spacebar' ||
    key.code === 'Space' ||
    key.keyCode === 32 ||
    key.keyCode === 160
  )
}

/** Ctrl+Shift+Space: cycle enabled schemes and off (includes Linux U+00A0 encoding). */
export function isCycleChord(key: WebImeKey): boolean {
  return key.ctrlKey && key.shiftKey && !key.metaKey && !key.altKey && isSpace(key)
}

/** Ctrl+Space: input method on/off. Matched by code because Chrome/Wayland may report Process/Unidentified. */
export function isPowerChord(key: WebImeKey): boolean {
  return (
    (key.key === ' ' || key.key === 'Spacebar' || key.code === 'Space' || key.keyCode === 32) &&
    key.ctrlKey &&
    !key.shiftKey &&
    !key.metaKey &&
    !key.altKey
  )
}

/** Ctrl+`: switch scheme without cycling off. Matched by physical code so dead-key layouts still match. */
export function isSchemeChord(key: WebImeKey): boolean {
  return (
    (key.code === 'Backquote' || (key.code === undefined && key.key === '`')) &&
    key.ctrlKey &&
    !key.shiftKey &&
    !key.metaKey &&
    !key.altKey
  )
}

export function pageDirection(key: WebImeKey): -1 | 1 | null {
  if (key.ctrlKey || key.metaKey || key.altKey || key.shiftKey) {
    return null
  }
  if (key.key === 'ArrowUp' || key.key === 'PageUp') {
    return -1
  }
  if (key.key === 'ArrowDown' || key.key === 'PageDown') {
    return 1
  }
  return null
}

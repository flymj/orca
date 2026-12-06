import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BuiltinImeSchemeId } from '../../../../shared/builtin-ime/builtin-ime-contract'
import { caretRect, placeHintBar } from '@/lib/builtin-ime/caret-rect'
import { editableTarget, type EditableTarget } from '@/lib/builtin-ime/editable-target'
import { defaultTextInserter } from '@/lib/builtin-ime/insert-text'
import { placePanel, type PanelPlacement } from '@/lib/builtin-ime/panel-position'
import { useBuiltinImeRuntime } from './use-builtin-ime-runtime'

function schemeName(id: BuiltinImeSchemeId | null | undefined): string {
  if (id === 'pinyin') {
    return '拼音'
  }
  if (id === 'wubi86') {
    return '五笔'
  }
  return '英文'
}

export function BuiltinImeOverlay(): React.JSX.Element {
  const { enabled, schemes, snapshot, controllerRef, selectCandidate, movePage } =
    useBuiltinImeRuntime()
  const [placement, setPlacement] = useState<PanelPlacement | null>(null)
  const [hint, setHint] = useState<{ left: number; top: number } | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<EditableTarget | null>(null)

  const reposition = useCallback(() => {
    const panel = panelRef.current
    const target = editableTarget(document)
    if (!panel || !target || panel.offsetWidth < 1 || panel.offsetHeight < 1) {
      return
    }
    const viewport = {
      width: window.visualViewport?.width ?? window.innerWidth,
      height: window.visualViewport?.height ?? window.innerHeight
    }
    const next = placePanel(
      caretRect(target),
      { width: panel.offsetWidth, height: panel.offsetHeight },
      viewport
    )
    setPlacement((current) =>
      current &&
      current.left === next.left &&
      current.top === next.top &&
      current.bottom === next.bottom &&
      current.maxHeight === next.maxHeight &&
      current.above === next.above
        ? current
        : next
    )
  }, [])

  useEffect(() => {
    if (!snapshot?.composing) {
      setPlacement(null)
      return
    }
    let frame = 0
    const schedule = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(reposition)
    }
    schedule()
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    window.visualViewport?.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('scroll', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.visualViewport?.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('scroll', schedule)
    }
  }, [snapshot?.composing, snapshot?.preedit, snapshot?.candidates.length, reposition])

  useEffect(() => {
    if (!enabled || schemes.length === 0) {
      setHint(null)
      return
    }
    const place = (): void => {
      const target = editableTarget(document)
      if (!target) {
        if (document.activeElement?.closest('[data-web-ime-hint]')) {
          return
        }
        setHint(null)
        return
      }
      editorRef.current = target
      const viewport = {
        width: window.visualViewport?.width ?? window.innerWidth,
        height: window.visualViewport?.height ?? window.innerHeight
      }
      const next = placeHintBar(target, viewport)
      setHint((current) =>
        current && current.left === next.left && current.top === next.top ? current : next
      )
    }
    place()
    document.addEventListener('focusin', place)
    document.addEventListener('focusout', place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('focusin', place)
      document.removeEventListener('focusout', place)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [enabled, schemes.length])

  const changeMode = (action: 'scheme' | 'language'): void => {
    const editor = editorRef.current
    if (!editor?.isConnected) {
      return
    }
    editor.focus({ preventScroll: true })
    if (editableTarget(document) !== editor) {
      return
    }
    if (action === 'scheme') {
      controllerRef.current?.cycle()
    } else {
      controllerRef.current?.toggleLatin()
    }
    editor.focus({ preventScroll: true })
  }

  const pickCandidate = (index: number): void => {
    const editor = editorRef.current ?? editableTarget(document)
    if (!editor?.isConnected) {
      return
    }
    editor.focus({ preventScroll: true })
    const committed = selectCandidate(index)
    if (committed) {
      defaultTextInserter(editor, committed)
    }
    editor.focus({ preventScroll: true })
  }

  const shortcut =
    enabled && hint && schemes.length > 0
      ? createPortal(
          <div
            data-web-ime-hint=""
            role="group"
            aria-label="内置输入法"
            className="fixed z-[90] flex max-w-[calc(100vw-1rem)] items-center gap-1 whitespace-nowrap rounded border border-border bg-popover px-1 py-0.5 text-xs text-muted-foreground shadow-sm"
            style={{ left: hint.left, top: hint.top }}
          >
            <button
              type="button"
              data-web-ime-scheme=""
              aria-label="切换输入法方案"
              title="切换输入法方案 · Ctrl+` / Ctrl+Shift+Space（Ctrl+Space 开关）"
              className="rounded px-1.5 py-0.5 hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => changeMode('scheme')}
            >
              {snapshot?.active ? schemeName(snapshot.scheme) : '输入法关闭'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              data-web-ime-language=""
              aria-label="切换中英文"
              aria-pressed={Boolean(snapshot?.active && !snapshot.latin)}
              disabled={!snapshot?.active}
              title="切换中英文 · 单击 Shift"
              className="rounded px-1.5 py-0.5 hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => changeMode('language')}
            >
              {snapshot?.active ? (snapshot.latin ? '英' : '中') : '中/英'}
            </button>
            <span className="px-1">Ctrl+Space 开关 · Ctrl+` 换方案 · Shift 中/英</span>
          </div>,
          document.body
        )
      : null

  const preeditText = snapshot
    ? snapshot.segmentedPreedit ||
      (snapshot.committedText ? `${snapshot.committedText}'${snapshot.preedit}` : snapshot.preedit)
    : ''

  const panel =
    snapshot?.active && !snapshot.latin && snapshot.composing
      ? createPortal(
          <div
            ref={panelRef}
            data-web-wubi-panel=""
            className="fixed z-[90] flex max-w-[calc(100vw-1rem)] items-baseline gap-3 overflow-x-auto whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-sm text-popover-foreground shadow-md"
            style={{
              left: placement?.left ?? 0,
              top: placement?.above ? 'auto' : placement?.top,
              bottom: placement?.above ? placement?.bottom : 'auto',
              visibility: placement ? 'visible' : 'hidden'
            }}
          >
            <span className="text-muted-foreground">
              {snapshot.scheme === 'pinyin' ? '拼音' : '五笔'} {preeditText}
            </span>
            <ol className="flex gap-x-2">
              {snapshot.candidates.map((candidate, index) => (
                <li key={`${candidate}-${index}`}>
                  <button
                    type="button"
                    className={
                      index === snapshot.activeIndex
                        ? 'rounded px-1 font-semibold text-primary hover:bg-accent'
                        : 'rounded px-1 hover:bg-accent hover:text-accent-foreground'
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pickCandidate(index)}
                  >
                    {index + 1}. {candidate}
                  </button>
                </li>
              ))}
            </ol>
            {(snapshot.hasPreviousPage || snapshot.hasNextPage) && (
              <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                {snapshot.hasPreviousPage && (
                  <button
                    type="button"
                    aria-label="上一页"
                    className="rounded px-1 hover:bg-accent"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => movePage(-1)}
                  >
                    ↑
                  </button>
                )}
                {snapshot.hasNextPage && (
                  <button
                    type="button"
                    aria-label="下一页"
                    className="rounded px-1 hover:bg-accent"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => movePage(1)}
                  >
                    ↓
                  </button>
                )}
              </span>
            )}
          </div>,
          document.body
        )
      : null

  return (
    <>
      {shortcut}
      {panel}
    </>
  )
}

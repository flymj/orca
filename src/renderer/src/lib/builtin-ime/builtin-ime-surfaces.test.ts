// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  nextEventLoop,
  openKittyPane
} from '../../components/terminal-pane/input/terminal-pane-input-test-harness'
import { WebImeAdapter } from './adapter'
import { WebImeController } from './controller'
import { parseImeIndex } from './core/index-format'
import { PinyinBigram } from './core/pinyin-bigram'
import { PinyinDictionary } from './core/pinyin-dict'
import { PinyinLearningStore } from './core/pinyin-learning'
import { SmartPinyinScheme } from './core/smart-pinyin'
import { WubiScheme } from './core/wubi'
import { builtinImePlatformDefault } from './enabled-storage'
import { defaultTextInserter } from './insert-text'
import { isSlashCommandContext } from './slash-policy'

const RESOURCES_IME = resolve(process.cwd(), 'resources', 'ime')

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function sendKeys(target: HTMLElement, keys: string[]): void {
  for (const key of keys) {
    const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    target.dispatchEvent(down)
    const up = new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true })
    target.dispatchEvent(up)
  }
}

describe('built-in IME dictionary codecs and schemes', () => {
  it('decodes bundled rime-pinyin-simp, rime-ice, bigram, and wubi86 assets', () => {
    const simpDict = PinyinDictionary.decode(
      readFileSync(resolve(RESOURCES_IME, 'pinyin', 'pinyin.dict'))
    )
    const bigram = PinyinBigram.decode(
      readFileSync(resolve(RESOURCES_IME, 'pinyin-bigram', 'pinyin-bigram.bin'))
    )
    const learning = new PinyinLearningStore({ dictionary: 'rime-pinyin-simp' })
    const smart = new SmartPinyinScheme(simpDict, { bigram, learning })

    for (const ch of 'nihao') {
      smart.press(ch)
    }
    expect(smart.segmentedPreedit).toBe("ni'hao")
    expect(smart.candidates()[0]).toBe('你好')
    expect(smart.select(0)).toBe('你好')

    smart.setFuzzyRules('common')
    for (const ch of 'zongguo') {
      smart.press(ch)
    }
    expect(smart.candidates()).toContain('中国')
    smart.reset()

    const iceDict = PinyinDictionary.decode(
      readFileSync(resolve(RESOURCES_IME, 'pinyin-ice', 'pinyin.dict'))
    )
    const iceSmart = new SmartPinyinScheme(iceDict, { bigram })
    for (const ch of 'womenyiqiqu') {
      iceSmart.press(ch)
    }
    expect(iceSmart.candidates()[0]).toBe('我们一起去')

    const wubiIndex = parseImeIndex(
      readFileSync(resolve(RESOURCES_IME, 'wubi', 'wubi86.index'), 'utf8'),
      { maxCodeLength: 4, lastCodeCharCode: 121 }
    )
    const wubi = new WubiScheme(wubiIndex)
    wubi.press('w')
    wubi.press('q')
    expect(wubi.candidates()).toContain('你')
    expect(wubi.select(wubi.candidates().indexOf('你'))).toBe('你')
  })

  it('defaults on for Linux and off for macOS, Windows, Android, and ChromeOS', () => {
    expect(
      builtinImePlatformDefault({
        platform: 'Linux x86_64',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'
      })
    ).toBe(true)
    expect(
      builtinImePlatformDefault({
        platform: 'MacIntel',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
      })
    ).toBe(false)
    expect(
      builtinImePlatformDefault({
        platform: 'Win32',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
      })
    ).toBe(false)
    expect(
      builtinImePlatformDefault({
        platform: 'Linux armv8l',
        userAgent: 'Mozilla/5.0 (Linux; Android 14)'
      })
    ).toBe(false)
    expect(
      builtinImePlatformDefault({
        platform: 'Linux x86_64',
        userAgent: 'Mozilla/5.0 (X11; CrOS x86_64)'
      })
    ).toBe(false)
  })
})

describe('built-in IME adapter across Orca editable surfaces', () => {
  function attachPinyinAdapter(): { controller: WebImeController; detach: () => void } {
    const dict = PinyinDictionary.decode(
      readFileSync(resolve(RESOURCES_IME, 'pinyin', 'pinyin.dict'))
    )
    const controller = new WebImeController({
      shouldStartComposition: (text, caret) => !isSlashCommandContext(text, caret)
    })
    controller.arm(['pinyin', 'wubi86'], true)
    controller.setScheme(new SmartPinyinScheme(dict))
    const adapter = new WebImeAdapter(document, controller, defaultTextInserter)
    adapter.attach()
    return { controller, detach: () => adapter.detach() }
  }

  it('commits Chinese into textarea and contenteditable while bypassing slash commands', () => {
    const { detach } = attachPinyinAdapter()
    try {
      const textarea = document.createElement('textarea')
      document.body.appendChild(textarea)
      textarea.focus()

      sendKeys(textarea, ['n', 'i', 'h', 'a', 'o', ' '])
      expect(textarea.value).toBe('你好')

      textarea.value = '/pl'
      textarea.setSelectionRange(3, 3)
      const slashLetter = new KeyboardEvent('keydown', {
        key: 'a',
        bubbles: true,
        cancelable: true
      })
      textarea.dispatchEvent(slashLetter)
      expect(slashLetter.defaultPrevented).toBe(false)

      const composer = document.createElement('div')
      composer.setAttribute('contenteditable', 'true')
      composer.tabIndex = 0
      document.body.appendChild(composer)
      composer.focus()

      sendKeys(composer, ['n', 'i', 'h', 'a', 'o', ' '])
      expect(composer.textContent).toBe('你好')

      // Orca-bound shortcuts (Ctrl+L, Ctrl+], Ctrl+Shift+I) must pass through untouched.
      for (const init of [
        { key: 'l', code: 'KeyL', ctrlKey: true },
        { key: ']', code: 'BracketRight', ctrlKey: true },
        { key: 'I', code: 'KeyI', ctrlKey: true, shiftKey: true }
      ]) {
        const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
        textarea.focus()
        textarea.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
      }

      // Shortcut recorder fields inside Settings must never be intercepted.
      const recorder = document.createElement('div')
      recorder.setAttribute('data-shortcut-recorder-active', 'true')
      const recorderInput = document.createElement('input')
      recorder.appendChild(recorderInput)
      document.body.appendChild(recorder)
      recorderInput.focus()
      const recorderKey = new KeyboardEvent('keydown', {
        key: 'n',
        bubbles: true,
        cancelable: true
      })
      recorderInput.dispatchEvent(recorderKey)
      expect(recorderKey.defaultPrevented).toBe(false)
    } finally {
      detach()
    }
  })

  it.each([
    ['a plain shell', ''],
    ['kitty report-all-keys mode', '\x1b[>11u']
  ])(
    'commits Chinese once into xterm.js under %s without leaking preedit',
    async (_, kittyPush) => {
      const { sent, textarea } = await openKittyPane(kittyPush)
      const { controller, detach } = attachPinyinAdapter()
      try {
        textarea.focus()
        sendKeys(textarea, ['n', 'i', 'h', 'a', 'o', ' '])
        await nextEventLoop()

        expect(sent.join('')).toBe('你好')
        expect(textarea.value).toBe('')

        // Orca-bound shortcuts (Ctrl+L, Ctrl+], Ctrl+Shift+I) must NOT be captured by the IME.
        const sentBeforeCtrlL = sent.length
        for (const [key, code, keyCode, shiftKey] of [
          ['l', 'KeyL', 76, false],
          [']', 'BracketRight', 221, false],
          ['I', 'KeyI', 73, true]
        ] as const) {
          const event = new KeyboardEvent('keydown', {
            key,
            code,
            ctrlKey: true,
            shiftKey,
            bubbles: true,
            cancelable: true
          })
          Object.defineProperty(event, 'keyCode', { value: keyCode })
          textarea.dispatchEvent(event)
        }
        expect(sent.length).toBeGreaterThan(sentBeforeCtrlL)
        expect(controller.snapshot().latin).toBe(false)
        expect(controller.snapshot().scheme).toBe('pinyin')

        // Shift+mousedown (Shift-click selection) must not toggle Chinese/English on keyup.
        textarea.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Shift', bubbles: true, cancelable: true })
        )
        textarea.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        textarea.dispatchEvent(
          new KeyboardEvent('keyup', { key: 'Shift', bubbles: true, cancelable: true })
        )
        expect(controller.snapshot().latin).toBe(false)

        // Bare Shift toggles Chinese/English; Ctrl+` switches scheme; Ctrl+Space toggles power.
        sendKeys(textarea, ['Shift'])
        expect(controller.snapshot().latin).toBe(true)

        const ctrlBackquote = new KeyboardEvent('keydown', {
          key: '`',
          code: 'Backquote',
          ctrlKey: true,
          bubbles: true,
          cancelable: true
        })
        textarea.dispatchEvent(ctrlBackquote)
        expect(ctrlBackquote.defaultPrevented).toBe(true)
        expect(controller.snapshot().scheme).toBe('wubi86')

        const ctrlSpace = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          ctrlKey: true,
          bubbles: true,
          cancelable: true
        })
        textarea.dispatchEvent(ctrlSpace)
        expect(ctrlSpace.defaultPrevented).toBe(true)
        expect(controller.snapshot().active).toBe(false)
      } finally {
        detach()
      }
    }
  )
})

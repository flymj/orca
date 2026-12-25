import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { AERIE_LAUNCH_SPEC } from '../../aerie/aerie-acp-launch-spec'
import {
  AERIE_CODING_MESSAGE_LIMIT,
  aerieControlledCodingLimitError,
  aeriePromptIntent,
  fitAerieCodingPrompt
} from '../../aerie/aerie-coding-message'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import type { ContentBlock } from '../generated/acp-protocol.generated'
import { acpDispatchPrompt } from './acp-prompt-content'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'aerie-bot-instruction-'))
  dirs.push(dir)
  return dir
}

function instruction(text: string): AgentJournalMessageItem {
  return { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] }
}

function session(agent: 'aerie' | 'antigravity', cwd: string) {
  return {
    spec: agent === 'aerie' ? AERIE_LAUNCH_SPEC : ANTIGRAVITY_LAUNCH_SPEC,
    connection: {
      initialize: async () => ({ protocolVersion: 1 as const, agentCapabilities: {} })
    },
    cwd
  }
}

async function sent(
  agent: 'aerie' | 'antigravity',
  cwd: string,
  text: string
): Promise<ContentBlock[]> {
  const blocks = await acpDispatchPrompt(instruction(text), session(agent, cwd))
  if (!Array.isArray(blocks)) {
    throw new Error('prompt refused')
  }
  return blocks
}

async function taskFile(cwd: string): Promise<string | null> {
  const names = await readdir(join(cwd, '.orca', 'aerie-tasks')).catch(() => [])
  const files = names.filter((name) => name.endsWith('.md'))
  return files.length === 1 ? join(cwd, '.orca', 'aerie-tasks', files[0]!) : null
}

it('writes an over-limit Aerie bot instruction to a task file and submits a short path', async () => {
  const cwd = await folder()
  const text = `Bot instruction.\n${'详'.repeat(AERIE_CODING_MESSAGE_LIMIT)}`
  expect(aerieControlledCodingLimitError(text)).toContain('controlled coding limit')
  expect(text.length).toBeGreaterThan(AERIE_CODING_MESSAGE_LIMIT)

  const blocks = await sent('aerie', cwd, text)
  const message = aeriePromptIntent(blocks)
  const path = await taskFile(cwd)

  expect(path).not.toBeNull()
  expect(message).toContain(path)
  expect(message?.length).toBeLessThanOrEqual(AERIE_CODING_MESSAGE_LIMIT)
  expect(aerieControlledCodingLimitError(message ?? '')).toBeNull()
  expect(await readFile(path!, 'utf8')).toBe(text)
  expect(blocks).toEqual([{ type: 'text', text: message }])
})

it('keeps a message of exactly 20000 UTF-16 code units and writes no task file', async () => {
  const cwd = await folder()
  const text = 'n'.repeat(AERIE_CODING_MESSAGE_LIMIT)
  const blocks = await sent('aerie', cwd, text)

  expect(blocks).toEqual([{ type: 'text', text }])
  expect(aerieControlledCodingLimitError(text)).toBeNull()
  expect(await taskFile(cwd)).toBeNull()
})

it('counts UTF-16 code units, so one emoji past the limit spills and the boundary does not', async () => {
  const emoji = '😀'
  expect(emoji.length).toBe(2)
  const held = await folder()
  const heldText = emoji.repeat(AERIE_CODING_MESSAGE_LIMIT / 2)
  expect(await sent('aerie', held, heldText)).toEqual([{ type: 'text', text: heldText }])
  expect(await taskFile(held)).toBeNull()

  const spilled = await folder()
  const spilledText = emoji.repeat(AERIE_CODING_MESSAGE_LIMIT / 2 + 1)
  const blocks = await sent('aerie', spilled, spilledText)
  const path = await taskFile(spilled)
  expect(path).not.toBeNull()
  expect(aeriePromptIntent(blocks)).toContain(path)
  expect(aerieControlledCodingLimitError(aeriePromptIntent(blocks) ?? '')).toBeNull()
  expect(await readFile(path!, 'utf8')).toBe(spilledText)
})

it('does not rewrite another agent when its launch message is over the Aerie limit', async () => {
  const cwd = await folder()
  const text = `Other agent.\n${'x'.repeat(AERIE_CODING_MESSAGE_LIMIT)}`
  expect(await sent('antigravity', cwd, text)).toEqual([{ type: 'text', text }])
  expect(await taskFile(cwd)).toBeNull()
})

it('spills over-limit text beside an image and keeps the image', async () => {
  const cwd = await folder()
  const image = { type: 'image' as const, data: 'aGk=', mimeType: 'image/png' }
  const blocks = await fitAerieCodingPrompt(cwd, [
    { type: 'text', text: 'n'.repeat(AERIE_CODING_MESSAGE_LIMIT + 1) },
    image
  ])
  expect(blocks).toHaveLength(2)
  expect(blocks[1]).toEqual(image)
  expect(aeriePromptIntent(blocks)?.length).toBeLessThan(AERIE_CODING_MESSAGE_LIMIT)
})

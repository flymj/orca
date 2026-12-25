// Aerie's coding run refuses the user message before the model starts.
// Flyclaw Runtime `prepareCodingRun` (`agent-core/src/rpc-server/run-preparation.ts`)
// trims the message and rejects it when `String#length` is over 20,000. That
// length is UTF-16 code units, and the refusal is why an Aerie bot dies in
// about a second. The recovery the error names is a task file plus a short
// message that points at it. Standing instructions in AGENTS.md are a
// different channel and stay untouched.

import { randomUUID } from 'node:crypto'
import { mkdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ContentBlock } from '../acp/generated/acp-protocol.generated'

export const AERIE_CODING_MESSAGE_LIMIT = 20_000

/** The message Aerie would submit beside any images, or null when a block is one it rejects. */
export function aeriePromptIntent(blocks: readonly ContentBlock[]): string | null {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'text') {
      parts.push(block.text)
    } else if (block.type === 'resource_link') {
      parts.push(block.uri)
    } else if (block.type !== 'image') {
      return null
    }
  }
  return parts.join('\n').trim()
}

/** The Runtime error for `message`, or null when that message would be admitted. */
export function aerieControlledCodingLimitError(message: string): string | null {
  const intent = message.trim()
  if (intent.length <= AERIE_CODING_MESSAGE_LIMIT) {
    return null
  }
  return (
    `message exceeds controlled coding limit: ${intent.length} UTF-16 code units; ` +
    `maximum ${AERIE_CODING_MESSAGE_LIMIT}. Put the detailed instructions in an accessible ` +
    'task file and submit a short message referencing its path.'
  )
}

/** Short prompt Aerie receives. `taskPath` is absolute and inside the session folder. */
export function aerieTaskFileMessage(taskPath: string): string {
  return `Read this UTF-8 file and follow every instruction in it. It is the whole request.\n\n${taskPath}`
}

/** Writes `intent` where the session's Aerie can read it, and returns that absolute path. */
export async function writeAerieTaskFile(cwd: string, intent: string): Promise<string> {
  const root = await realpath(cwd)
  const dir = join(root, '.orca', 'aerie-tasks')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `${randomUUID()}.md`)
  const staged = `${path}.${randomUUID()}`
  await writeFile(staged, intent, { encoding: 'utf8', mode: 0o600 })
  try {
    await rename(staged, path)
  } catch (error) {
    await unlink(staged).catch(() => undefined)
    throw error
  }
  return path
}

/**
 * Leaves a message Aerie would admit as it is. A longer one is written whole
 * into the session folder and replaced by a short path reference.
 */
export async function fitAerieCodingPrompt(
  cwd: string,
  blocks: ContentBlock[]
): Promise<ContentBlock[]> {
  const intent = aeriePromptIntent(blocks)
  if (intent === null || intent.length <= AERIE_CODING_MESSAGE_LIMIT) {
    return blocks
  }
  const taskPath = await writeAerieTaskFile(cwd, intent)
  const reference = aerieTaskFileMessage(taskPath)
  if (reference.trim().length > AERIE_CODING_MESSAGE_LIMIT) {
    throw new Error(
      `Aerie task-file reference is ${reference.trim().length} UTF-16 code units; maximum ${AERIE_CODING_MESSAGE_LIMIT}`
    )
  }
  return [{ type: 'text', text: reference }, ...blocks.filter((block) => block.type === 'image')]
}

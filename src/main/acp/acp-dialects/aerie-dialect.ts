import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import { acpErrorDataWords, type AcpAgentError } from '../transport/acp-errors'
import type { AcpDialect } from './acp-dialect'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function aerieErrorMessage(error: AcpAgentError): string {
  return [error.message, acpErrorDataWords(error.data)].filter(Boolean).join(': ')
}

const AERIE_ERROR_PREFIX = /^(?:Internal error:\s*|Invalid params:\s*)/i

// Keep the saved session when reopen fails transiently (executor reconnect/timeout, active Run, or
// Runtime build mismatch) so Orca does not silently replace it with an empty conversation.
const AERIE_REOPEN_KEEP_SESSION_PATTERN =
  /machine executor (?:disconnected|connection is closed|observation timed out|is starting or draining)|session has an active runtime run|session already has an active operation|runtime build does not match/i

// Aerie Runtime shell tool outputs report snake_case `exit_code`; normalize so Orca displays exit status uniformly.
function normalizeToolUpdate(update: ToolCallUpdate): ToolCallUpdate {
  if (!isRecord(update.rawOutput)) {
    return update
  }
  const output = update.rawOutput
  if (typeof output.exitCode === 'number' || typeof output.exit_code !== 'number') {
    return update
  }
  return {
    ...update,
    rawOutput: {
      ...output,
      exitCode: output.exit_code
    }
  }
}

export const AERIE_ACP_DIALECT: AcpDialect = {
  normalizeToolUpdate,
  reopenRefusedKeepSession: (error) =>
    AERIE_REOPEN_KEEP_SESSION_PATTERN.test(aerieErrorMessage(error)),
  sessionLost: (error) => /unknown session:/i.test(aerieErrorMessage(error)),
  promptErrorDetail: (error) =>
    aerieErrorMessage(error).replace(AERIE_ERROR_PREFIX, '').trim() || undefined,
  compactionReply: (text) =>
    /^nothing to compact\.?$/i.test(text.trim())
      ? { outcome: 'skipped', detail: 'Nothing to compact' }
      : undefined,
  skillDescription: (command) =>
    isRecord(command._meta) && command._meta.kind === 'skill' ? command.description : null
}

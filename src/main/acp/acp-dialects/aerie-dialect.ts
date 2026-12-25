import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import {
  ACP_FORM_ELICITATION_METHOD,
  acpFormElicitationPresentation,
  acpFormShowsEveryField
} from '../requests/acp-form-elicitation'
import { isAcpUrlElicitation } from '../requests/acp-url-elicitation'
import { AcpRpcError, acpErrorDataWords, type AcpAgentError } from '../transport/acp-errors'
import type { AcpDialect, AcpRequestPresentation } from './acp-dialect'
import { ACP_EXTENSION_SESSION_STEERING } from './acp-steering-dialect'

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

// A server reads a form as data, so one the card would cut off is refused; Aerie then says to answer it there.
function mcpServerForm(method: string, params: unknown): AcpRequestPresentation | undefined {
  if (
    method !== ACP_FORM_ELICITATION_METHOD ||
    isAcpUrlElicitation(params) ||
    !isRecord(params) ||
    !isRecord(params._meta) ||
    typeof params._meta.aerieMcpServer !== 'string'
  ) {
    return undefined
  }
  const presentation = acpFormElicitationPresentation(params)
  if (!acpFormShowsEveryField(params, presentation)) {
    throw new AcpRpcError(-32602, 'This MCP form has more fields than Orca shows')
  }
  return presentation
}

export const AERIE_ACP_DIALECT: AcpDialect = {
  // Without forms, Aerie asks in text and an MCP server's question stops the run.
  clientCapabilities: { elicitation: { form: {} } },
  sessionSteering: ACP_EXTENSION_SESSION_STEERING,
  request: mcpServerForm,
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

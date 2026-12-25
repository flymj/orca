import { describe, expect, it } from 'vitest'
import { AcpAgentError } from '../transport/acp-errors'
import { AERIE_ACP_DIALECT } from './aerie-dialect'

describe('AERIE_ACP_DIALECT', () => {
  it('keeps the saved session on transient Runtime/executor reopen failures', () => {
    const keepCases = [
      new AcpAgentError(-32603, 'Internal error', {
        details: 'Machine executor disconnected; accepted work may still be running'
      }),
      new AcpAgentError(
        -32603,
        'Machine executor observation timed out; accepted work may still be running'
      ),
      new AcpAgentError(-32603, 'Machine executor is starting or draining; retry after it settles'),
      new AcpAgentError(
        -32603,
        'Session has an active Runtime Run. Finish or cancel it before loading.'
      ),
      new AcpAgentError(-32602, 'Session already has an active operation'),
      new AcpAgentError(
        -32603,
        'The attached Flyclaw Runtime build does not match this Aerie CLI release.'
      )
    ]
    for (const error of keepCases) {
      expect(AERIE_ACP_DIALECT.reopenRefusedKeepSession?.(error), error.message).toBe(true)
    }
    const nonTransient = new AcpAgentError(-32002, 'Session not found')
    expect(AERIE_ACP_DIALECT.reopenRefusedKeepSession?.(nonTransient)).toBe(false)
  })

  it('classifies ACP skill commands separately from slash commands', () => {
    expect(
      AERIE_ACP_DIALECT.skillDescription?.({
        name: 'bailian.cli',
        description: 'Bailian CLI skill',
        _meta: { kind: 'skill', skillId: 'user:bailian.cli' }
      })
    ).toBe('Bailian CLI skill')
    expect(
      AERIE_ACP_DIALECT.skillDescription?.({
        name: 'review',
        description: 'Review changes'
      })
    ).toBeNull()
  })

  it('recognizes no-op compaction replies and normalizes snake_case exit_code', () => {
    expect(AERIE_ACP_DIALECT.compactionReply?.('Nothing to compact.')).toEqual({
      outcome: 'skipped',
      detail: 'Nothing to compact'
    })
    expect(AERIE_ACP_DIALECT.compactionReply?.('Session compacted.')).toBeUndefined()
    expect(
      AERIE_ACP_DIALECT.normalizeToolUpdate?.({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        rawOutput: { exit_code: 0, stdout: 'ok' }
      })
    ).toMatchObject({ rawOutput: { exit_code: 0, exitCode: 0, stdout: 'ok' } })
  })

  it('refuses an MCP server form the card would cut off, and answers one it shows whole', () => {
    const form = (count: number) => ({
      mode: 'form',
      message: 'MCP · knowloom',
      _meta: { aerieMcpServer: 'knowloom' },
      requestedSchema: {
        type: 'object',
        required: ['q1'],
        properties: Object.fromEntries(
          Array.from({ length: count }, (_, index) => [
            `q${index + 1}`,
            { type: 'string', title: `Field ${index + 1}` }
          ])
        )
      }
    })
    expect(() => AERIE_ACP_DIALECT.request?.('elicitation/create', form(5))).toThrow(/more fields/)
    const shown = AERIE_ACP_DIALECT.request?.('elicitation/create', form(1))
    expect(
      shown?.reply({
        kind: 'answers',
        answers: [{ questionId: 'q1', optionIds: [], other: 'docs' }]
      })
    ).toEqual({ action: 'accept', content: { q1: 'docs' } })
  })
})

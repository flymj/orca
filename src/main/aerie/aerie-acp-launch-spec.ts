import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { AERIE_ACP_DIALECT } from '../acp/acp-dialects/aerie-dialect'
import { directoryAccountBinding, type AcpAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverAerieInstructions } from '../acp/launch/acp-instructions'
import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/** Parse `aerie config show --json` into ACP model choices matching `aerie acp --model`. */
export function parseAerieModelListing(stdout: string): AgentSessionModelOption[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return []
  }
  const root = recordValue(parsed)
  const data = recordValue(root?.data)
  const rawModels = Array.isArray(data?.models) ? data.models : []
  const purposes = recordValue(recordValue(data?.config)?.purposes)
  const configuredCodingDefault =
    nonEmptyString(purposes?.coding) ?? nonEmptyString(recordValue(purposes?.coding)?.model_id)

  const seen = new Set<string>()
  const models: AgentSessionModelOption[] = []
  for (const item of rawModels) {
    const entry = recordValue(item)
    const id = nonEmptyString(entry?.model_id)
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    const label = nonEmptyString(entry?.model_label) ?? nonEmptyString(entry?.label) ?? id
    const providerLabel = nonEmptyString(entry?.provider_label) ?? nonEmptyString(entry?.provider)
    models.push({
      id,
      label,
      ...(providerLabel && providerLabel !== label ? { description: providerLabel } : {}),
      isDefault: configuredCodingDefault ? id === configuredCodingDefault : false,
      efforts: [],
      defaultEffort: undefined,
      declaredDefaultEffort: null
    })
  }
  if (models.length > 0 && !models.some((model) => model.isDefault)) {
    models[0] = { ...models[0]!, isDefault: true }
  }
  return models
}

const AERIE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['--continue', '-c'],
      markers: ['--session', '-s']
    })
}

const aerieHomeBinding = directoryAccountBinding('AERIE_HOME', (homePath) =>
  join(homePath, '.aerie')
)

// Leave AERIE_HOME unset for the default home so Aerie preserves its own ~/.flyclaw / ~/.aerie resolution.
const AERIE_ACCOUNT: AcpAccountBinding = {
  ...aerieHomeBinding,
  environment: (home, env) => {
    const pinned = aerieHomeBinding.environment(home, env)
    const defaultFolder = join(homedir(), '.aerie')
    return env.AERIE_HOME === undefined && pinned.AERIE_HOME === defaultFolder ? env : pinned
  }
}

export const AERIE_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'aerie',
  command: 'aerie',
  args: ({ fullAccess, model }) => [
    'acp',
    '--protocol',
    '1',
    '--approval-mode',
    fullAccess ? 'full_access' : 'request_approval',
    ...(model ? ['--model', model] : [])
  ],
  launchesWithModel: true,
  env: {},
  dialect: AERIE_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('aerie')?.loginCommand ?? [],
  account: AERIE_ACCOUNT,
  installDirectories: ({ homePath }) => [join(homePath, '.local', 'bin')],
  modelDiscovery: {
    kind: 'command',
    args: ['config', 'show', '--json'],
    parse: parseAerieModelListing,
    listingNamesConfiguredModel: false
  },
  botToolsOff: 'Aerie ACP only accepts client MCP servers in full-access writable sessions',
  instructions: deliverAerieInstructions,
  instructionsInWorkspace: true,
  compaction: true,
  transcriptImport: null,
  sessionHistory: AERIE_SESSION_HISTORY,
  // No session/delete over ACP: a naming task would leave a session in Aerie's history.
  keepsEverySession: true
}

const AERIE_NON_INTERACTIVE_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'run',
  'acp',
  'approval',
  'resend',
  'control',
  'cancel',
  'session',
  'worktree',
  'memory',
  'runtime',
  'imagegen',
  'config',
  'hooks',
  'update',
  'doctor',
  'version',
  'logs',
  'storage',
  'marketplace',
  'plugin',
  'ui',
  'help'
])

const AERIE_NON_INTERACTIVE_FLAGS: ReadonlySet<string> = new Set([
  '--version',
  '-V',
  '--help',
  '-h',
  '--check-in-process-runtime',
  '--smoke'
])

/** Subcommands and probe flags exit or speak JSON-RPC rather than opening Aerie's interactive TUI. */
export function isAerieHeadlessCommand(tokens: readonly string[]): boolean {
  const first = tokens[1]
  if (!first) {
    return false
  }
  if (AERIE_NON_INTERACTIVE_SUBCOMMANDS.has(first)) {
    return true
  }
  return tokens.slice(1).some((token) => AERIE_NON_INTERACTIVE_FLAGS.has(token))
}

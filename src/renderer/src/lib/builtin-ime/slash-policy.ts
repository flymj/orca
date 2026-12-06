/** Slash-prefixed command tokens bypass built-in IME composition. */
export function isSlashCommandContext(value: string, caret: number): boolean {
  const prefix = value.slice(0, caret)
  const token = prefix.slice(Math.max(prefix.lastIndexOf('\n'), prefix.lastIndexOf(' ')) + 1)
  return token.startsWith('/')
}

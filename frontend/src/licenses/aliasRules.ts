/** Same limits as the backend's alias_field: the router builds its JSON by
 * hand, so no quotes, backslashes or control characters. */
export const ALIAS_MAX_LENGTH = 60

function forbidden(ch: string): boolean {
  const code = ch.charCodeAt(0)
  return ch === '"' || ch === '\\' || code < 0x20 || code === 0x7f
}

export function aliasError(alias: string): string | undefined {
  if ([...alias].length > ALIAS_MAX_LENGTH) return `Up to ${ALIAS_MAX_LENGTH} characters.`
  if ([...alias].some(forbidden)) return 'No quotes or backslashes.'
  return undefined
}

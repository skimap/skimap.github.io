const ID = /^[A-Za-z0-9_-]{22}$/

/** Reads `?group=<id>` from location.search; null when absent or not a valid id. */
export function parseInvite(search: string): string | null {
  const g = new URLSearchParams(search).get('group')
  return g !== null && ID.test(g) ? g : null
}

/** `base` is origin + path (no query or hash); `hash` is location.hash, kept after the query. */
export function inviteUrl(base: string, group: string, hash: string): string {
  return `${base}?group=${group}${hash}`
}

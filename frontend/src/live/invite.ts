const ID = /^[A-Za-z0-9_-]{22}$/

/** Reads `?group=<id>` from location.search; null when absent or not a valid id. */
export function parseInvite(search: string): string | null {
  const g = new URLSearchParams(search).get('group')
  return g !== null && ID.test(g) ? g : null
}

/** True when the address carries a `group` parameter that cannot lead to a join: the site has no live server, or
 * the id is malformed. It only decides whether to tell the visitor; joining is unchanged. */
export function inviteProblem(search: string, liveOn: boolean): boolean {
  const g = new URLSearchParams(search).get('group')
  return g !== null && (!liveOn || !ID.test(g))
}

/** `base` is origin + path (no query or hash); `hash` is location.hash, kept after the query. */
export function inviteUrl(base: string, group: string, hash: string): string {
  return `${base}?group=${group}${hash}`
}

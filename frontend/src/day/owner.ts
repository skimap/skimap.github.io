// Whether the signed-in person is the site owner: GET /day/admin answers 200 for an owner and 403 for
// everyone else. Asked once per token; an offline or failed answer is "not owner for now" and is asked
// again the next time it is wanted.
import {admin, type AdminView, dayEnabled} from './client'

export type OwnerCheck = 'owner' | 'not_owner' | 'unknown' | 'signed_out' | 'skipped'

let known: {token: string; owner: boolean; reported: number} | null = null
let inflight: string | null = null
const subs = new Set<() => void>()

export function subscribeOwner(fn: () => void): () => void {
  subs.add(fn)
  return () => { subs.delete(fn) }
}

/** What waits for the owner: the reported items and the suggested names. */
export const toReview = (v: AdminView | undefined): number => (v?.reported?.length ?? 0) + (v?.names?.length ?? 0)

/** How many items to review the owner's list held when last seen (0 for anyone else). */
export function reportedCount(token: string | null): number {
  return token !== null && known?.token === token && known.owner ? known.reported : 0
}

/** The owner's list was loaded or changed: keep the count shown on the More row in step. */
export function noteReported(token: string, n: number): void {
  if (known?.token !== token || !known.owner || known.reported === n) return
  known = {...known, reported: n}
  subs.forEach(f => f())
}

/** The answer for this token, false until it is known. */
export function ownerOf(token: string | null): boolean {
  return token !== null && known?.token === token && known.owner
}

/** The server has said, for this token, whether it is an owner (so "not an owner" can be told from "not known yet"). */
export function ownerAnswered(token: string | null): boolean {
  return token !== null && known?.token === token
}

/** What to do with a pending "?review=1" (the owner's upload notification): open the reports once the
 *  server says owner, drop the request if it says anyone else, wait until it has answered. */
export function reviewStep(s: {owner: boolean; answered: boolean}): 'open' | 'drop' | 'wait' {
  if (!s.answered) return 'wait'
  return s.owner ? 'open' : 'drop'
}

/** `refresh` asks an owner's count again (a non-owner stays settled: one question per token). */
export async function checkOwner(token: string | null, enabled = dayEnabled(), refresh = false): Promise<OwnerCheck> {
  if (!enabled || !token) return 'skipped'
  if (known?.token === token && !(refresh && known.owner)) return known.owner ? 'owner' : 'not_owner'
  if (inflight === token) return 'unknown'
  inflight = token
  try {
    const r = await admin(token)
    if (r.ok) return settle(token, true, toReview(r.data))
    if (r.status === 403) return settle(token, false, 0)
    if (known?.token === token && known.owner) return 'owner' // a failed refresh keeps the last count
    return r.status === 401 ? 'signed_out' : 'unknown'
  } finally {
    if (inflight === token) inflight = null
  }
}

function settle(token: string, owner: boolean, reported: number): OwnerCheck {
  known = {token, owner, reported}
  subs.forEach(f => f())
  return owner ? 'owner' : 'not_owner'
}

export function resetOwner(): void { known = null; inflight = null }

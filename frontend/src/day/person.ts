// The optional name of an account: what the staff see on a ski day, and the signed-in person's own, which Account
// changes and the group sheets fill in. Kept in memory only, for one session token at a time.
import {useEffect, useSyncExternalStore} from 'react'
import {format, type StringKey} from '../i18n'
import {me} from './client'

/** Who is behind a ski day: the last six characters of the account id, and the name if the person gave one. */
export interface Person {id: string; name: string | null}

/** The name, or "Skier 4f2a1c"; null when the server did not say. */
export const personLabel = (p: Person | null | undefined, t: (k: StringKey) => string): string | null =>
  p ? p.name ?? format(t('person.unnamed'), {id: p.id}) : null

let known: {token: string; name: string | null} | null = null
const subs = new Set<() => void>()
const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } }

/** The server said this account's name; undefined comes from a server that has none. */
export function notePersonName(token: string, name: string | null | undefined): void {
  if (name === undefined || (known?.token === token && known.name === name)) return
  known = {token, name}
  subs.forEach(f => f())
}

/** null: no name. undefined: not known (yet), or a server from before names. */
export const personNameOf = (token: string | null): string | null | undefined =>
  token !== null && known?.token === token ? known.name : undefined

/** The signed-in person's name. Asked from the server once `wanted`, unless it is known already. */
export function usePersonName(token: string | null, wanted = false): string | null | undefined {
  const name = useSyncExternalStore(subscribe, () => personNameOf(token), () => undefined)
  useEffect(() => {
    if (!wanted || !token || personNameOf(token) !== undefined) return
    void me(token).then(r => { if (r.ok) notePersonName(token, r.data.name) })
  }, [token, wanted])
  return name
}

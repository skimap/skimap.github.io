// What Account's rows and pages need from the server, asked for once when Account opens.
import {useCallback, useEffect, useState} from 'react'
import {backupSummary} from '../day/backup'
import {backupState, buildState, limits, myUploads, snowModel, uploadRoom, type BackupInfo, type BuildInfo, type DayResult, type Limits,
  type SnowModelInfo, type UploadRoom} from '../day/client'
import {refreshPace, type MySpeed} from '../day/pace'
import {addKey, type AddKey} from '../day/shortcut'
import {fill} from './Limits'
import {roomIsLow} from './UploadLimit'

/** absent: a server from before this part existed. */
export type Loaded<T> = {state: 'loading' | 'failed' | 'absent'} | {state: 'ready'; data: T}

interface Parts {
  /** How many ski days they have. */
  days: Loaded<number>
  speed: Loaded<MySpeed>
  key: Loaded<AddKey | null>
  limits: Loaded<Limits>
  /** The owner's four. */
  build: Loaded<BuildInfo>
  backup: Loaded<BackupInfo>
  room: Loaded<UploadRoom>
  snow: Loaded<SnowModelInfo>
}
const LOADING = {state: 'loading'} as const
const NOTHING: Parts = {days: LOADING, speed: LOADING, key: LOADING, limits: LOADING, build: LOADING, backup: LOADING, room: LOADING, snow: LOADING}

/** The server's answer; `data` may turn down one that is not what it should be. */
export function loaded<T, U>(r: DayResult<T>, data: (d: T) => U | undefined): Loaded<U> {
  if (!r.ok) return {state: r.status === 404 ? 'absent' : 'failed'}
  const d = data(r.data)
  return d === undefined ? {state: 'failed'} : {state: 'ready', data: d}
}

/** The fullest of today's limits. */
export function limitState({account, network}: Limits): 'fine' | 'near' | 'full' {
  const states = [...account, ...network].map(r => r.max === null ? 'fine' : fill(r.used, r.max).state)
  return states.includes('full') ? 'full' : states.includes('near') ? 'near' : 'fine'
}

/** How the site does, for the owner: what is wrong, or fine. null when a part did not answer or is not set up. */
export function siteState({build, backup, room, paused, now}: Pick<Parts, 'build' | 'backup' | 'room'> & {paused: boolean; now: Date}): {problems: number} | 'paused' | 'fine' | null {
  const copies = backup.state === 'ready' && backup.data.set_up ? backupSummary(backup.data.copies, now) : null
  const problems = [build.state === 'ready' && build.data.state === 'failed', copies?.late === true, room.state === 'ready' && roomIsLow(room.data)].filter(Boolean).length
  if (problems > 0) return {problems}
  if (paused) return 'paused'
  return build.state === 'ready' && copies && room.state === 'ready' ? 'fine' : null
}

export interface AccountStatus extends Parts {
  setSpeed: (s: MySpeed) => void
  setKey: (k: AddKey | null) => void
  /** Asks for everything again. */
  retry: () => void
}

/** `reloads` goes up when signing out elsewhere or joining accounts changed things. `onSite`: the owner's page is open; the
 *  owner's parts are read again when it is left, because the map may have been started there. */
export function useAccountStatus({open, token, owner, reloads, onSite}: {open: boolean; token: string | null; owner: boolean; reloads: number; onSite: boolean}): AccountStatus {
  const [kept, setKept] = useState<{token: string | null; parts: Parts}>({token: null, parts: NOTHING})
  const [tries, setTries] = useState(0)
  /** What was there stays when asking again fails. */
  const put = useCallback((from: string, next: Partial<Parts>) => setKept(cur => {
    const parts = cur.token === from ? cur.parts : NOTHING
    const news = Object.entries(next).filter(([k, v]) => !(v.state === 'failed' && parts[k as keyof Parts].state === 'ready'))
    return {token: from, parts: {...parts, ...Object.fromEntries(news)}}
  }), [])
  useEffect(() => {
    if (!open || !token) return
    let live = true
    const take = (next: Partial<Parts>) => { if (live) put(token, next) }
    void myUploads(token).then(r => take({days: loaded(r, d => Array.isArray(d?.uploads) ? d.uploads.length : undefined)}))
    void refreshPace(token, true).then(r => { if (r) take({speed: loaded(r, d => d)}) })
    void addKey(token).then(r => take({key: loaded(r, d => d.key ?? null)}))
    void limits(token).then(r => take({limits: loaded(r, d => Array.isArray(d?.account) ? d : undefined)}))
    return () => { live = false }
  }, [open, token, reloads, tries, put])
  useEffect(() => {
    if (!open || !token || !owner || onSite) return
    let live = true
    const take = (next: Partial<Parts>) => { if (live) put(token, next) }
    void buildState(token).then(r => take({build: loaded(r, d => d)}))
    void backupState(token).then(r => take({backup: loaded(r, d => d)}))
    void uploadRoom(token).then(r => take({room: loaded(r, d => d)}))
    void snowModel(token).then(r => take({snow: loaded(r, d => Array.isArray(d?.learned) ? d : undefined)}))
    return () => { live = false }
  }, [open, token, owner, onSite, tries, put])
  return {
    ...(kept.token === token ? kept.parts : NOTHING),
    setSpeed: s => { if (token) put(token, {speed: {state: 'ready', data: s}}) },
    setKey: k => { if (token) put(token, {key: {state: 'ready', data: k}}) },
    retry: () => setTries(n => n + 1),
  }
}

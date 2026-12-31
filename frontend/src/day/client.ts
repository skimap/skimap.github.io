// The "add your day" server (day/server.py). With VITE_DAY_URL empty nothing here is called.

import type {Person} from './person'

/** VITE_DAY_URL is the repository variable DAY_URL, "https://live.siterkep.hu/day" (tools/fetch_day.py adds /export to it).
 *  Every path below starts with /day itself, so the suffix is taken off here. */
export const DAY_URL: string = (import.meta.env.VITE_DAY_URL ?? '').replace(/\/+$/, '').replace(/\/day$/, '')

export function dayEnabled(): boolean {
  return DAY_URL !== ''
}

export type DayResult<T> = {ok: true; data: T} | {ok: false; status: number | 'offline'; code?: string}

export interface UploadOk {
  id: string; parts: number; season: string
  /** The date the server keeps for the day; missing from a server that does not know dates yet. */
  date?: string | null
}
export type DayStatus = 'map' | 'tonight' | 'hidden'
export interface MyUpload {
  id: string; added: string; season: string; parts: number; resort: string | null
  /** The day it was skied, YYYY-MM-DD; missing from an older day server, null where the file is gone. */
  date?: string | null
  /** Distance skied, km. */
  km: number
  /** On the public map, going there at tonight's build, or hidden (by the person or an editor). */
  status: DayStatus
  /** Off the map because somebody reported it; only the owner can put it back. */
  reported?: boolean
  /** The person's own skiing: it counts for their speed. Missing from an older day server. */
  mine?: boolean
  /** At most 48 [lon, lat] points of the day, for a small picture. */
  sketch: number[][]
}
export interface ReportedItem {
  /** Whose ski day it is about; null for anything else, missing from an older day server. */
  person?: Person | null
  kind: 'descent' | 'segment' | 'track'
  target: string
  reasons: Record<string, number>
  hidden: boolean
  official: boolean
  /** tracks only: an archive file (queued, hidden only by the owner) rather than a visitor's upload */
  archive?: boolean
}
/** The last three are missing from an older day server. */
export interface RecentUpload { id: string; added: string; season: string; parts: number; resort?: string | null; hidden?: boolean; official?: boolean }
/** `disk_low`: the server is short of space and takes no uploads. */
/** A suggested name for a ski area without one, and an approved one. `near`: the town the card named it by. */
export interface AreaName { area: string; name: string; lat: number; lon: number; near: string }
export interface NameIdea extends AreaName { id: number; added: string }
export type NamelessPlace = Omit<AreaName, 'name'>
export type NameDecision = {action: 'approve'; id: number; name: string} | {action: 'reject'; id: number} | {action: 'take_back'; area: string}
/** As NAME_MIN and NAME_MAX in day/names.py. */
export const NAME_MIN = 2
export const NAME_MAX = 80
/** An older day server sends no names. */
export interface AdminView { reported: ReportedItem[]; recent: RecentUpload[]; disk_low?: boolean; names?: NameIdea[]; named?: AreaName[] }
export type AdminAction = 'restore' | 'accept' | 'official'
export type TrackAction = 'hide' | 'restore' | 'accept' | 'official' | 'dismiss'

const TIMEOUT_MS = 8000
/** A GPX can be 5 MB, sent from a phone on a slope: an abort mid-upload could leave a stored upload the user then repeats. */
const UPLOAD_TIMEOUT_MS = 90_000

/** One request to the day server. Never throws; a network failure or the timeout is 'offline'. */
export async function dayRequest<T>(path: string, init: RequestInit = {}, token?: string,
  timeoutMs = TIMEOUT_MS): Promise<DayResult<T>> {
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(DAY_URL + path, {...init, headers, signal: ctl.signal})
    if (!res.ok) {
      let code: string | undefined
      try {
        const body = await res.json()
        if (typeof body?.error === 'string') code = body.error
      } catch { /* no body */ }
      return {ok: false, status: res.status, code}
    }
    if (res.status === 204) return {ok: true, data: undefined as T}
    return {ok: true, data: await res.json() as T}
  } catch {
    return {ok: false, status: 'offline'}
  } finally {
    clearTimeout(timer)
  }
}

const json = (method: string, body: unknown): RequestInit => ({
  method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
})

/** `day` is the date of the ski day as the person left it (an older day server ignores it). */
export const upload = (file: Blob, token: string, day?: string) =>
  dayRequest<UploadOk>(`/day/uploads${day ? `?date=${encodeURIComponent(day)}` : ''}`, {method: 'POST', headers: {'Content-Type': 'application/gpx+xml'}, body: file}, token, UPLOAD_TIMEOUT_MS)

export const myUploads = (token: string) => dayRequest<{uploads: MyUpload[]}>('/day/uploads', {}, token)
/** One upload's cleaned parts ([lat, lon, …] points), for the person who added it or a site owner. A part id works too. */
export interface UploadTrack { id: string; added: string; season: string; parts: {points: number[][]}[] }
export const uploadTrack = (id: string, token: string) => dayRequest<UploadTrack>(`/day/uploads/${encodeURIComponent(id)}`, {}, token)

export const STOP_KINDS = ['lift', 'hut', 'toilet', 'wait', 'other'] as const
export type StopKind = typeof STOP_KINDS[number]
/** One stop of a day. `s`: seconds; `name`: of the hut near it, whatever the kind; `at`: its start in seconds since 1970 and
 *  `p`: [lat, lon], both missing from an older day server; `was`: the estimate's kind, where the person corrected it. */
export interface DayStop { kind: StopKind; s: number; name?: string; at?: number; p?: [number, number]; was?: StopKind }
const stopsPath = (id: string) => `/day/uploads/${encodeURIComponent(id)}/stops`
/** The stops of an own day, null when its recording is gone. An older day server answers 404. The first time the server
 *  reads the whole recording, so it may take a few seconds. */
export const dayStops = (id: string, token: string) =>
  dayRequest<{stops: DayStop[] | null}>(stopsPath(id), {}, token, 20_000)
/** What the stop that starts at `at` was; null: as estimated. */
export const correctStop = (id: string, at: number, kind: StopKind | null, token: string) =>
  dayRequest<{stops: DayStop[]}>(stopsPath(id), json('POST', {at, kind}), token)

export const deleteUpload = (id: string, token: string) =>
  dayRequest<void>(`/day/uploads/${encodeURIComponent(id)}`, {method: 'DELETE'}, token)

/** Hides one of the person's own days from the public map, or shows it again. */
export const hideUpload = (token: string, id: string, hidden: boolean) =>
  dayRequest<{ok: true}>(`/day/uploads/${encodeURIComponent(id)}/hide`, json('POST', {hidden}), token)

/** `queued` in the answer: the owner looks at it first, and nothing is hidden yet. */
export const report = (kind: 'descent' | 'segment' | 'track', target: string, reason: string, token: string) =>
  dayRequest<{queued?: boolean} | undefined>('/day/reports', json('POST', {kind, target, reason}), token)

/** Which descents and, per map version, slope sections are off the map. The descents come as short hashes of their names,
 * so the answer does not list what was taken down; an older server ignores `v` and sends the names (`files`). */
export const hiddenFiles = () => dayRequest<{keys?: string[]; files?: string[]; segments?: Record<string, string[]>}>('/day/hidden?v=2')

export const admin = (token: string) => dayRequest<AdminView>('/day/admin', {}, token)
/** The signed-in account's own id (an owner puts it in DAY_OWNERS) and whether it owns the site. */
export const me = (token: string) => dayRequest<{id: string; owner: boolean; editor?: boolean; passkeys?: number; google?: boolean;
  /** The name the person gave their account, null when none. Missing from an older day server. */ name?: string | null}>('/day/me', {}, token)
/** An empty name takes it away. The answer is the name as it is kept. */
export const saveMyName = (name: string, token: string) => dayRequest<{name: string | null}>('/day/me', json('POST', {name}), token)

/** One daily limit: `max` null where nothing stops this account. `what` a newer server may add is not shown. */
export interface LimitRow {what: string; used: number; max: number | null}
/** Today's use of the limits, the account's own and the network's (everybody on this connection). `resets`: seconds since 1970. */
export interface Limits {resets: number; account: LimitRow[]; network: LimitRow[]}
export const limits = (token: string) => dayRequest<Limits>('/day/limits', {}, token)

export const adminAction = (id: string, action: AdminAction, token: string) =>
  dayRequest<void>(`/day/admin/${encodeURIComponent(id)}`, json('POST', {action}), token)

/** The owner's decision on a reported track (the name goes in the body: archive names hold spaces). */
export const adminTrack = (target: string, action: TrackAction, token: string) =>
  dayRequest<void>('/day/admin/track', json('POST', {target, action}), token)

/** A name for a ski area that has none: the owner decides. */
export const suggestName = (place: NamelessPlace, name: string, token: string) =>
  dayRequest<void>('/day/names', json('POST', {...place, name}), token)
export const decideName = (d: NameDecision, token: string) => dayRequest<void>('/day/admin/names', json('POST', d), token)

export const logout = (token: string) => dayRequest<void>('/day/logout', {method: 'POST'}, token)

export const deleteAccount = (token: string) => dayRequest<void>('/day/account', {method: 'DELETE'}, token)

export type BuildKind = 'queued' | 'running' | 'done' | 'failed' | 'none'
export interface BuildInfo { state: BuildKind; started: string | null; finished: string | null }

/** The owner's map build: the latest GitHub run, and starting a new one. */
export const buildState = (token: string) => dayRequest<BuildInfo>('/day/admin/build', {}, token)
export const startBuild = (token: string) => dayRequest<Record<string, never>>('/day/admin/build', {method: 'POST'}, token, 20_000)

/** The backups the homeserver last reported: ISO times, the newest last. An older day server answers 404. */
export interface BackupInfo { set_up: boolean; copies: string[] }
export const backupState = (token: string) => dayRequest<BackupInfo>('/day/admin/backup', {}, token)

/** How many days the server keeps and the most it takes; at `max` it refuses new ones. An older day server answers 404. */
export interface UploadRoom { count: number; max: number }
export const uploadRoom = (token: string) => dayRequest<UploadRoom>('/day/admin/uploads', {}, token)

/** How the snow model does (day/snow.py snow_view). Points: 0 icy to 4 slushy. `right` and `weeks` count only answers to its own
 *  prediction; `week` is a Monday. `learned`: -1 harder, 1 softer, 0 not sure yet. `next`: a new version waits for its test. */
export interface SnowModelInfo {
  answers: number; days: number
  right: {yes: number; of: number}
  weeks: {week: string; yes: number; of: number}[]
  missed: {one: number; more: number; most: [number, number] | null}
  resorts: {name: string; shift: number; days: number}[]
  learned: [string, -1 | 0 | 1][]
  /** `made` is null for the first one, which learned from no answer. */
  version: {id: number; made: string | null; answers: number}
  next: {seen: number; of: number} | null
}
/** An older day server answers 404. */
export const snowModel = (token: string) => dayRequest<SnowModelInfo>('/day/admin/snow', {}, token)

/** Upload notifications: the server's VAPID public key (base64url), and the phone's push subscription endpoint. */
export const pushKey = (token: string) => dayRequest<{key: string}>('/day/push/key', {}, token)
export const addPush = (endpoint: string, token: string) => dayRequest<void>('/day/push', json('POST', {endpoint}), token)
export const removePush = (endpoint: string, token: string) => dayRequest<void>('/day/push', json('DELETE', {endpoint}), token)


export type PushUse = 'owner' | 'day'
/** "Your day is on the map": any account's own switch for this device, apart from the owner's one. */
export const addDayPush = (endpoint: string, token: string) => dayRequest<void>('/day/push/day', json('POST', {endpoint}), token)
export const removeDayPush = (endpoint: string, token: string) => dayRequest<void>('/day/push/day', json('DELETE', {endpoint}), token)
/** What this account has this device's address turned on for. */
export const pushUses = (endpoint: string, token: string) => dayRequest<{uses: PushUse[]}>('/day/push/uses', json('POST', {endpoint}), token)

/** The European ski areas the nightly build gives sun and terrain shading first (owner only). */
export const getPriority = (token: string) => dayRequest<{areas: string[]}>('/day/admin/priority', {}, token)
export const setPriority = (areas: string[], token: string) => dayRequest<void>('/day/admin/priority', json('POST', {areas}), token)

export interface PasskeyInfo { id: string; added: string | null }
export const myPasskeys = (token: string) => dayRequest<{passkeys: PasskeyInfo[]}>('/day/passkeys', {}, token)
/** Also signs the account's other devices out. Needs a sign-in from the last ten minutes. */
export const removePasskey = (id: string, token: string) =>
  dayRequest<void>(`/day/passkeys/${encodeURIComponent(id)}`, {method: 'DELETE'}, token)
export const logoutOthers = (token: string) => dayRequest<void>('/day/logout/others', {method: 'POST'}, token)

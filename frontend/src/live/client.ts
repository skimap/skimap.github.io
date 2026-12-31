import type {LatLon, Mode} from '../route/graph'

export const LIVE_URL: string = (import.meta.env.VITE_LIVE_URL ?? '').replace(/\/+$/, '')

export type WayKind = 'easy' | 'hard'
export interface Member {
  id: string; name: string; lat: number | null; lon: number | null; acc: number | null; age: number; eta: number | null
  /** The way chosen where the group splits up; `due`: seconds until the expected arrival, below 0 once that has passed. */
  way?: WayKind; due?: number | null; there?: boolean
}
export interface Meet {
  lat: number; lon: number; label: string; mode: Mode; noLifts: boolean; by: string; age: number
  /** The group splits up on the way there: `mode` is the easier way, the harder one leads through these points. */
  split?: {id: string; via: LatLon[]}
}
/** `meet` is undefined when the server predates the meeting point. `split`: the server knows groups that split up. */
export interface PostOk { members: Member[]; meet: Meet | null | undefined; split?: boolean }
export type LiveFailure = 'offline' | 'ended' | 'busy' | 'full' | 'bad-name'
export type MeetFailure = LiveFailure | 'not-member'
export type MeetInput = {lat: number; lon: number; label: string; mode: Mode; noLifts: boolean; split?: {via: LatLon[]}}

/** Characters the server takes although they do not show: names in some scripts and emoji are made with them. */
const JOINERS = /[\u200c\u200d\u{E0020}-\u{E007F}]/u

/** The name without the invisible characters that a paste can bring along; the server refuses those (live/server.py `_plain`). */
export const cleanName = (name: string): string =>
  [...name].filter(c => JOINERS.test(c) || !/[\p{Cc}\p{Cf}]/u.test(c)).join('').trim()

const TIMEOUT_MS = 8000
let warnedBadRequest = false

export function newId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function request(path: string, init: RequestInit): Promise<Response | 'offline'> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    return await fetch(LIVE_URL + path, {...init, signal: ctl.signal})
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

function failure(status: number): LiveFailure {
  if (status === 404) return 'ended'
  if (status === 429) return 'busy'
  if (status === 409 || status === 503) return 'full'
  if (status === 400 && !warnedBadRequest) {
    warnedBadRequest = true
    console.warn('live: server rejected a request as malformed (client bug)')
  }
  return 'offline'
}

async function errorOf(res: Response): Promise<unknown> {
  try { return (await res.json())?.error } catch { return null }
}

export async function createGroup(): Promise<string | LiveFailure> {
  const res = await request('/g', {method: 'POST'})
  if (res === 'offline') return 'offline'
  if (!res.ok) return failure(res.status)
  try {
    const body = await res.json()
    return typeof body?.group === 'string' ? body.group : 'offline'
  } catch {
    return 'offline'
  }
}

const MODES: readonly string[] = ['fastest', 'blue', 'red']

const isPoint = (p: unknown): p is LatLon => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number')

function parseSplit(raw: unknown): Meet['split'] {
  const s = raw as Meet['split'] | null
  return s && typeof s === 'object' && typeof s.id === 'string' && Array.isArray(s.via) && s.via.length > 0 && s.via.every(isPoint) ? {id: s.id, via: s.via} : undefined
}

/** undefined only for undefined input; null for null or anything malformed. */
export function parseMeet(raw: unknown): Meet | null | undefined {
  if (raw === undefined) return undefined
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  if (typeof m.lat !== 'number' || typeof m.lon !== 'number' || typeof m.label !== 'string'
    || typeof m.mode !== 'string' || !MODES.includes(m.mode) || typeof m.noLifts !== 'boolean'
    || typeof m.by !== 'string' || typeof m.age !== 'number') return null
  const split = parseSplit(m.split)
  return {lat: m.lat, lon: m.lon, label: m.label, mode: m.mode as Mode, noLifts: m.noLifts, by: m.by, age: m.age, ...(split ? {split} : {})}
}

function parseMembers(raw: unknown[]): Member[] {
  return raw.map(r => {
    const {way, due, there, ...m} = r as Member
    return {...m, eta: typeof m.eta === 'number' ? m.eta : null,
      ...(way === 'easy' || way === 'hard' ? {way, due: typeof due === 'number' ? due : null, there: there === true} : {})}
  })
}

async function readPostOk(res: Response): Promise<PostOk | 'offline'> {
  try {
    const body = await res.json()
    if (!Array.isArray(body?.members)) return 'offline'
    return {members: parseMembers(body.members), meet: parseMeet(body.meet), ...(body.split === true ? {split: true} : {})}
  } catch {
    return 'offline'
  }
}

function meetFailure(status: number): MeetFailure {
  if (status === 403) return 'not-member'
  if (status === 404) return 'offline'
  return failure(status)
}

export async function postPosition(
  group: string,
  me: {member: string; name: string; lat: number | null; lon: number | null; acc: number | null; eta: number | null; pick?: {split: string; way: WayKind}},
): Promise<PostOk | LiveFailure> {
  const res = await request(`/g/${encodeURIComponent(group)}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(me),
  })
  if (res === 'offline') return 'offline'
  if (res.status === 400 && await errorOf(res) === 'bad_name') return 'bad-name'
  if (!res.ok) return failure(res.status)
  return readPostOk(res)
}

export async function setMeet(group: string, member: string, meet: MeetInput): Promise<PostOk | MeetFailure> {
  const res = await request(`/g/${encodeURIComponent(group)}/meet`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({member, ...meet}),
  })
  if (res === 'offline') return 'offline'
  if (!res.ok) return meetFailure(res.status)
  const ok = await readPostOk(res)
  return ok === 'offline' || ok.meet === undefined ? 'offline' : ok
}

export async function clearMeet(group: string, member: string): Promise<'ok' | MeetFailure> {
  const res = await request(`/g/${encodeURIComponent(group)}/meet?member=${encodeURIComponent(member)}`, {method: 'DELETE'})
  if (res === 'offline') return 'offline'
  return res.ok ? 'ok' : meetFailure(res.status)
}

/** Best effort: never throws. */
export async function leaveGroup(group: string, member: string): Promise<void> {
  await request(`/g/${encodeURIComponent(group)}/${encodeURIComponent(member)}`, {method: 'DELETE'})
}

// A person's own speed. The server compares their ski days with the planner's times (day/pace.py) and gives four
// factors, by steepness; the route's slopes are multiplied with them. Kept on the phone, so it works without a network.
// While a route is followed the phone also notes how today goes; that never leaves it.
import {useEffect, useMemo, useRef, useSyncExternalStore} from 'react'
import type {RouteGraph} from '../route/graph'
import {getToken} from './auth'
import {dayEnabled, dayRequest, type DayResult} from './client'

/** % typical grade between the four bands; the same in day/pace.py. */
export const BANDS = [15, 25, 40]
export interface MySpeed {
  on: boolean
  /** Ski days it is made from, and how many it takes. */
  days: number; needed: number
  /** A day was added that is not worked in yet. */
  waiting: boolean
  factors: number[] | null
  /** Average speed by band; null where the person hardly skied. */
  kmh: (number | null)[] | null
}
/** `today`: how much longer (above 1) slopes take the person today than usual. */
export interface Pace { factors: number[]; today: number }

const KEY = 'skimap.pace', TODAY_KEY = 'skimap.pace.today'
export const ASK_AGAIN_MS = 10 * 60 * 1000
const SKI = 1
/** The usual speed counts like this many seconds of today's skiing. */
const TODAY_PULL_S = 600

export const bandOf = (grade: number | null) => grade === null ? 0 : BANDS.filter(b => grade >= b).length

/** Four sane numbers, or null for anything else. */
export function asFactors(v: unknown): number[] | null {
  return Array.isArray(v) && v.length === BANDS.length + 1 && v.every(f => typeof f === 'number' && f >= 0.2 && f <= 5) ? v : null
}

/** The network with the person's own times on its slopes; lifts and walks stay. */
export function paced(g: RouteGraph, pace: Pace | null): RouteGraph {
  if (!pace) return g
  return {...g, edges: g.edges.map(e => e.kind === SKI ? {...e, time: e.time * pace.factors[bandOf(e.grade)] * pace.today} : e)}
}

// -- the server --

export const mySpeed = (token: string) => dayRequest<MySpeed>('/day/speed', {}, token)
const post = (path: string, body: unknown): [string, RequestInit] =>
  [path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}]
/** Whether a day of the list is the person's own skiing. */
export const setMine = (token: string, id: string, mine: boolean) =>
  dayRequest<{ok: true}>(...post(`/day/uploads/${encodeURIComponent(id)}/mine`, {mine}), token)
/** Off: the server deletes what it worked out, and so does this phone. */
export async function setSpeedOn(token: string, on: boolean): Promise<DayResult<MySpeed>> {
  const r = await dayRequest<MySpeed>(...post('/day/speed', {on}), token)
  if (r.ok && getToken() === token) keep(r.data)
  return r
}

// -- what the phone keeps --

const listeners = new Set<() => void>()
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null } }
const write = (key: string, v: unknown) => {
  try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)) } catch { /* private mode */ }
}
let factors: number[] | null | undefined // undefined: not read yet
const kept = () => factors === undefined ? factors = asFactors(read(KEY)) : factors

function save(next: number[] | null) {
  if (JSON.stringify(next) === JSON.stringify(kept())) return
  factors = next
  write(KEY, next)
  listeners.forEach(l => l())
}
function keep(s: MySpeed) {
  save(s.on ? asFactors(s.factors) : null)
  if (!s.on) forgetToday()
}

let asked: {token: string; at: number} | null = null
/** Reads the person's speed again, at most every ten minutes unless `now`. Without an answer the kept one stays. */
export async function refreshPace(token: string, now = false): Promise<DayResult<MySpeed> | null> {
  if (!dayEnabled() || (!now && asked?.token === token && Date.now() - asked.at < ASK_AGAIN_MS)) return null
  asked = {token, at: Date.now()}
  const r = await mySpeed(token)
  if (getToken() !== token) return null // signed out, or somebody else, meanwhile
  if (r.ok) keep(r.data)
  else if (r.status === 404) save(null) // a server from before this
  else asked = null
  return r
}

/** Nothing of a person stays on the phone when they sign out. */
export function forgetPace() { asked = null; save(null); forgetToday() }

// -- today --

interface Today { day: string; real: number; planned: number }
let today: Today | null | undefined
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }
function todayAt(now: number): Today {
  if (today === undefined) {
    const v = read(TODAY_KEY) as Today | null
    today = v && typeof v.day === 'string' && v.real >= 0 && v.planned >= 0 ? v : null
  }
  return today?.day === dayOf(now) ? today : {day: dayOf(now), real: 0, planned: 0}
}
function forgetToday() { today = null; write(TODAY_KEY, null) }

/** Slopes skied while following: seconds taken, and seconds at the person's usual speed. */
export function noteToday(real: number, planned: number, now: number) {
  const t = todayAt(now)
  today = {day: t.day, real: t.real + real, planned: t.planned + planned}
  write(TODAY_KEY, today)
}
export function todayFactor(now: number): number {
  const t = todayAt(now)
  return Math.min(2, Math.max(0.5, (t.real + TODAY_PULL_S) / (t.planned + TODAY_PULL_S)))
}

// -- in the app --

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** The pace to plan with, or null for everybody's times. It stands still while a route is followed: a change would plan
 *  that route anew; the bar corrects the time left by itself (FollowLayer). */
export function usePace(token: string | null, wanted: boolean, following: boolean): Pace | null {
  const own = useSyncExternalStore(subscribe, kept, () => null)
  useEffect(() => {
    if (!token) forgetPace()
    else if (wanted) void refreshPace(token)
  }, [token, wanted])
  const day = Math.round(todayFactor(Date.now()) * 100) / 100
  const fresh = useMemo(() => own && token ? {factors: own, today: day} : null, [own, token, day])
  const held = useRef(fresh)
  if (!following) held.current = fresh
  return held.current
}

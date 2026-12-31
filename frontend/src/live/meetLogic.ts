import type {LatLon, Mode} from '../route/graph'
import type {Meet, Member, WayKind} from './client'
import {ARRIVED_M, metres} from './eta'

export const LABEL_MAX = 40, STALE_ETA_S = 300

export type EtaView = {kind: 'there'} | {kind: 'min'; min: number} | {kind: 'away'; metres: number} | {kind: 'unknown'}
type Point = Pick<Meet, 'lat' | 'lon'>

function distance(m: Member, meet: Point): number | null {
  return m.lat === null || m.lon === null ? null : metres([m.lat, m.lon], [meet.lat, meet.lon])
}

export function memberEta(m: Member, meet: Point, elapsed = 0): EtaView {
  const age = m.age + elapsed
  const d = distance(m, meet)
  const fresh = m.eta !== null && age <= STALE_ETA_S
  if (d !== null && d <= ARRIVED_M) return {kind: 'there'}
  if (fresh && m.eta === 0) return {kind: 'there'}
  if (fresh) return {kind: 'min', min: Math.max(1, Math.round((m.eta! - age) / 60))}
  return d === null ? {kind: 'unknown'} : {kind: 'away', metres: d}
}

function rank(v: EtaView): [number, number] {
  switch (v.kind) {
    case 'min': return [0, v.min]
    case 'away': return [1, v.metres]
    case 'unknown': return [2, 0]
    case 'there': return [3, 0]
  }
}

/** Latest arrival first: minutes, then distance, then unknown, then those already there. */
export function sortByEta(others: Member[], meet: Point, elapsed = 0): Member[] {
  const keyed = others.map(m => ({m, r: rank(memberEta(m, meet, elapsed))}))
  return keyed.sort((a, b) => a.r[0] - b.r[0] || b.r[1] - a.r[1]).map(k => k.m)
}

/** Minutes until the last member with a known ETA arrives, or null when there is none. */
export function everyoneMin(members: Member[], meet: Point, elapsed = 0): number | null {
  let max: number | null = null
  for (const m of members) {
    const v = memberEta(m, meet, elapsed)
    if (v.kind === 'min' && (max === null || v.min > max)) max = v.min
  }
  return max
}

/** Strip control and format characters, trim, cap at LABEL_MAX code points. */
export function cleanLabel(s: string | null): string {
  if (!s) return ''
  return Array.from(s.replace(/[\p{Cc}\p{Cf}]/gu, '').trim()).slice(0, LABEL_MAX).join('').trim()
}

export function meetKey(m: Meet): string {
  return [m.lat.toFixed(5), m.lon.toFixed(5), m.label, m.mode, m.noLifts, m.by, ...(m.split ? [m.split.id] : [])].join('|')
}

export interface BannerMemory { seen: string | null; at: LatLon | null }
export interface Banner { kind: 'set' | 'moved' | 'split'; name: string; label: string }

/** `meet` undefined means the server does not know meets: keep everything as is. */
export function nextBanner(
  mem: BannerMemory, meet: Meet | null | undefined, members: Member[], me: string, followTo: LatLon | null,
): {memory: BannerMemory; banner: Banner | null} {
  if (meet === undefined) return {memory: mem, banner: null}
  if (meet === null) return {memory: {seen: null, at: null}, banner: null}
  const key = meetKey(meet)
  const to: LatLon = [meet.lat, meet.lon]
  const memory = {seen: key, at: to}
  if (key === mem.seen || meet.by === me) return {memory, banner: null}
  let kind: Banner['kind'] = meet.split ? 'split' : 'set'
  if (followTo && !meet.split) {
    if (metres(followTo, to) <= ARRIVED_M) return {memory, banner: null}
    if (mem.at && metres(followTo, mem.at) <= ARRIVED_M) kind = 'moved'
  }
  const name = members.find(m => m.id === meet.by)?.name ?? '?'
  return {memory, banner: {kind, name, label: meet.label}}
}

/** A pending "route me there" can start once the route sheet has planned to the same point. */
export function autoGoReady(pending: LatLon | null, planned: {to: LatLon} | null): boolean {
  return !!pending && !!planned && metres(pending, planned.to) <= 5
}

export interface PendingGo { to: LatLon; key: string }
export interface SheetReport { key: string; settled: boolean; planned: {to: LatLon} | null }

/** "Route me there" may start Go once, from the first settled result of the sheet it opened (`pending.key`).
 * A result from another sheet, or one still loading, changes nothing; any settled result disarms. */
export function decideAutoGo(pending: PendingGo | null, r: SheetReport): {go: boolean; pending: PendingGo | null} {
  if (!pending) return {go: false, pending: null}
  if (r.key !== pending.key || !r.settled) return {go: false, pending}
  return {go: autoGoReady(pending.to, r.planned), pending: null}
}

export function meetRouteStart(meet: Pick<Meet, 'lat' | 'lon' | 'mode' | 'noLifts'>, nonce: string):
  {key: string; initial: {to: LatLon; mode: Mode; noLifts: boolean}} {
  return {
    key: [meet.lat.toFixed(5), meet.lon.toFixed(5), meet.mode, meet.noLifts, nonce].join('|'),
    initial: {to: [meet.lat, meet.lon], mode: meet.mode, noLifts: meet.noLifts},
  }
}

/** The route to where a split group meets again, on the way that this person takes. `via`: the points of the harder way that lie ahead. */
export function splitRouteStart(meet: Pick<Meet, 'lat' | 'lon' | 'mode'>, way: WayKind, via: LatLon[], nonce: string) {
  const hard = way === 'hard'
  return {
    key: ['split', meet.lat.toFixed(5), meet.lon.toFixed(5), way, nonce].join('|'),
    initial: {to: [meet.lat, meet.lon] as LatLon, mode: hard ? 'fastest' as const : meet.mode, noLifts: false, sunny: false, stops: hard ? via : [], agreed: true},
  }
}

/** An empty start for the route sheet after Clear: a new key remounts it, so it does not redraw the cleared route. */
export function clearedRouteStart(nonce: string): {key: string; initial?: undefined} {
  return {key: `cleared|${nonce}`}
}

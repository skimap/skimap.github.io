import {route, snap, type LatLon, type Mode, type RouteGraph, type RouteResult} from '../route/graph'
import {NO_FIX_S} from '../route/follow'
import type {Meet, WayKind} from './client'

export const ARRIVED_M = 50, FIX_MAX_AGE_MS = 60_000, SNAP_MAX_M = 300, ETA_MAX_S = 86_400

const R = 6_371_000
const rad = (d: number) => d * Math.PI / 180

/** Great-circle distance in metres. */
export function metres(a: LatLon, b: LatLon): number {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface Planner {
  route(from: LatLon, to: LatLon, mode: Mode, opts: {noLifts: boolean}): RouteResult
  snapDist(at: LatLon, mode: Mode): number | null
}

export function planner(g: RouteGraph): Planner {
  return {
    route: (from, to, mode, opts) => route(g, from, to, mode, opts),
    snapDist: (at, mode) => snap(g, at, mode)?.dist ?? null,
  }
}

export interface EtaInput {
  meet: Pick<Meet, 'lat' | 'lon' | 'mode' | 'noLifts' | 'split'>
  /** The way this person took, where the group splits up. */
  way?: WayKind | null
  /** t in ms, same clock as `now` */
  fix: {at: LatLon; t: number} | null
  now: number
  /** null: routes data not loaded */
  planner: Planner | null
  /** follow bar progress; `at` is ms of its last report */
  following: {to: LatLon; timeLeft: number; at: number} | null
}

/** Seconds to the meeting point from this phone, or null when unknown. Never above what the server accepts. */
export function computeEta(i: EtaInput): number | null {
  const s = estimate(i)
  return s === null || s > ETA_MAX_S ? null : s
}

function estimate({meet, way, fix, now, planner, following}: EtaInput): number | null {
  if (!fix || now - fix.t > FIX_MAX_AGE_MS) return null
  const to: LatLon = [meet.lat, meet.lon]
  if (metres(fix.at, to) <= ARRIVED_M) return 0
  if (following && now - following.at < NO_FIX_S * 1000 && metres(following.to, to) <= ARRIVED_M) {
    return Math.round(following.timeLeft)
  }
  // Where they are on the harder way is only known while it is followed; the quickest way from here would be another one.
  if (!planner || (meet.split && way === 'hard')) return null
  const d = planner.snapDist(fix.at, meet.mode)
  if (d === null || d > SNAP_MAX_M) return null
  const r = planner.route(fix.at, to, meet.mode, {noLifts: meet.noLifts})
  return r.ok ? Math.round(r.total) : null
}

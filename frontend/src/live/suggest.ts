// "Where shall we meet?": the end of a lift that the last one of the group reaches soonest.
import {timesFrom, type LatLon, type RouteGraph} from '../route/graph'
import type {Member} from './client'
import {STALE_ETA_S} from './meetLogic'

export interface Reach { id: string; name: string; seconds: number }
export interface Suggestion {
  at: LatLon
  /** The lift's name, and which of its ends. */
  lift: string; end: 'top' | 'bottom'
  /** Who gets there when (an estimate), the last one first. */
  reach: Reach[]
  /** Who is not counted: no fresh position, or not near any slope or lift. */
  without: string[]
}

/** Whose position is known and fresh: [lat, lon], else null. */
export const seenAt = (m: Member, elapsed = 0): LatLon | null =>
  m.lat !== null && m.lon !== null && m.age + elapsed <= STALE_ETA_S ? [m.lat, m.lon] : null

/** The ends of the named lifts; a lift that runs both ways has no top. */
function places(g: RouteGraph): {node: number; lift: string; end: 'top' | 'bottom'}[] {
  const lifts = g.edges.filter(e => e.kind === 0 && e.name !== null && !e.down)
  const ways = new Set(lifts.map(e => `${e.from}>${e.to}`))
  return lifts.filter(e => !ways.has(`${e.to}>${e.from}`))
    .flatMap(e => [{node: e.to, lift: e.name!, end: 'top' as const}, {node: e.from, lift: e.name!, end: 'bottom' as const}])
}

/** `mine`: the same network at this person's own speed; the friends' speeds are not known here.
 *  null: fewer than two can be counted, or there is no place that they all reach. */
export function suggestMeet(g: RouteGraph, members: Member[], opts: {noLifts?: boolean; elapsed?: number; mine?: {id: string | null; graph: RouteGraph}} = {}): Suggestion | null {
  const known = members.map(m => {
    const at = seenAt(m, opts.elapsed)
    return {m, times: at && timesFrom(opts.mine?.id === m.id ? opts.mine.graph : g, at, 'fastest', opts.noLifts)}
  })
  const counted = known.flatMap(k => k.times ? [{m: k.m, times: k.times}] : [])
  if (counted.length < 2) return null
  let best: ReturnType<typeof places>[number] | null = null, last = Infinity, sum = Infinity
  for (const p of places(g)) {
    let l = 0, s = 0
    for (const c of counted) { l = Math.max(l, c.times[p.node]); s += c.times[p.node] }
    if (l < last || (l === last && s < sum)) { best = p; last = l; sum = s }
  }
  if (!best) return null
  const {node, lift, end} = best
  return {
    at: [g.nodes[node][1], g.nodes[node][0]], lift, end,
    reach: counted.map(c => ({id: c.m.id, name: c.m.name, seconds: Math.round(c.times[node])})).sort((a, b) => b.seconds - a.seconds),
    without: known.filter(k => !k.times).map(k => k.m.name),
  }
}

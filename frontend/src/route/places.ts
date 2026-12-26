// Finding a place by the name of a run, a lift or a hut, for choosing a route point without pointing at the map.
import type {HutKind} from '../map/huts'
import type {LatLon, RouteGraph} from './graph'

export interface Place { name: string; kind: 'liftTop' | 'liftBottom' | 'runTop' | HutKind; at: LatLon; km: number }
/** A hut, bar or toilet by the name it is found by. */
export interface NamedHut { name: string; kind: HutKind; at: LatLon }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Two places of one name and kind nearer than this are one. */
const SAME_KM = 0.5
/** The list of huts is that of all Europe, the runs and lifts are those around the map: a hut farther away is no answer. */
const HUT_KM = 30

function kmBetween(a: LatLon, b: LatLon): number {
    const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180)
    return Math.hypot(a[0] - b[0], (a[1] - b[1]) * k) * 111.195
}

/** The runs, lifts and huts whose name holds `query`: names that begin with it first, then the nearest to `near`. */
export function findPlaces(g: RouteGraph, query: string, near: LatLon, max = 6, huts: NamedHut[] = []): Place[] {
    const q = plain(query.trim())
    if (!q) return []
    const rank = (name: string) => { const p = plain(name); return p === q ? 0 : p.startsWith(q) ? 1 : p.split(/[\s·,/()-]+/).some(w => w.startsWith(q)) ? 2 : p.includes(q) ? 3 : -1 }
    const at = (node: number): LatLon => [g.nodes[node][1], g.nodes[node][0]]
    // the top of a run is where none of its own stretches ends
    const ends = new Set(g.edges.filter(e => e.kind === 1).map(e => `${e.run}:${e.to}`))
    const found: (Place & {rank: number})[] = []
    const add = (name: string, kind: Place['kind'], node: number, r: number) => found.push({name, kind, at: at(node), km: kmBetween(at(node), near), rank: r})
    for (const e of g.edges) {
        if (e.name === null || e.down) continue
        const r = rank(e.name)
        if (r < 0) continue
        if (e.kind === 0) { add(e.name, 'liftBottom', e.from, r); add(e.name, 'liftTop', e.to, r) }
        else if (e.kind === 1 && !ends.has(`${e.run}:${e.from}`)) add(e.name, 'runTop', e.from, r)
    }
    for (const h of huts) {
        const km = kmBetween(h.at, near), r = km <= HUT_KM ? rank(h.name) : -1
        if (r >= 0) found.push({name: h.name, kind: h.kind, at: h.at, km, rank: r})
    }
    found.sort((a, b) => a.rank - b.rank || a.km - b.km)
    const out: Place[] = []
    for (const {rank: _, ...p} of found) {
        if (out.length >= max) break
        if (!out.some(o => o.name === p.name && o.kind === p.kind && kmBetween(o.at, p.at) < SAME_KM)) out.push(p)
    }
    return out
}

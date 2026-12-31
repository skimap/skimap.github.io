// "Split up and meet again": the bottoms of lifts that an easier and a harder way lead to, for a group at one place, and
// what one phone plans once such a place is agreed (docs/superpowers/specs/2026-12-30-split-and-rejoin-design.md).
import type {RouteOk} from '../route/follow'
import type {WayKind} from './client'
import {edgesNear, GRADE_LIMIT, Heap, LIFT, SKI, snap, WALK, type LatLon, type Planned, type RouteGraph} from '../route/graph'
import {trip, walked} from '../route/ways'

export type Limit = 'blue' | 'red'
/** One more ride for the harder way: its lift, the points that lead over it, and the way. */
export interface Lap {lift: string; via: LatLon[]; hard: RouteOk}
export interface SplitPlace {at: LatLon; lift: string; limit: Limit; easy: RouteOk; hard: RouteOk; /** Points on the harder way (at most 3). */ via: LatLon[]; lap: Lap | null}
export interface SplitOptions {limit: Limit; closed?: ReadonlySet<number>; /** The lifts still run, so one more ride is possible. */ lifts?: boolean}

/** The friends' own speeds are not known: who takes the easier way counts slower than usual, who takes the harder one faster. */
const SLOW = 1.2, FAST = 0.8
const EASY_MIN_S = 120, EASY_MAX_S = 1800
/** Steeper slope that only the harder way has, and how far from the easier way it lies. */
const OWN_M = 300, APART_M = 75
const SHARED = 0.5
const WALK_EDGE_S = 60, WALK_S = 120, ON_FOOT = 5
/** From here on one group waits long. */
export const WAIT_S = 180
/** Two lifts that begin this close are one place. */
const SAME_PLACE_M = 150
const START_M = 60
/** How much the slopes within the limit count in the search for a harder way. */
const PULLS = [1, 2, 4]
const LAPS_TRIED = 6
const M_PER_DEG = 111195

type LonLat = [number, number]
const metres = (a: LonLat, b: LonLat) => Math.hypot((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * M_PER_DEG
const latLon = ([lon, lat]: LonLat): LatLon => [lat, lon]

const atPace = (g: RouteGraph, f: number): RouteGraph => ({...g, edges: g.edges.map(e => e.kind === SKI ? {...e, time: e.time * f} : e)})

/** Where a line is at a share of its length. */
function pointAt(g: RouteGraph, edge: number, share: number): LonLat {
  const {geom} = g.edges[edge], line = g.geoms[geom], cum = g.cum[geom], d = cum[cum.length - 1] * share
  const i = Math.max(1, cum.findIndex(c => c >= d)), t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
  return [line[i - 1][0] + t * (line[i][0] - line[i - 1][0]), line[i - 1][1] + t * (line[i][1] - line[i - 1][1])]
}

function farFrom(g: RouteGraph, edge: number, way: number[]): boolean {
  if (g.edges[edge].geom < 0) return false
  const at = pointAt(g, edge, 0.5), k = Math.cos(at[1] * Math.PI / 180), apart = APART_M / M_PER_DEG
  return way.every(e => {
    const line = g.edges[e].geom < 0 ? [] : g.geoms[g.edges[e].geom]
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - at[0]) * k, ay = line[i - 1][1] - at[1], dx = (line[i][0] - at[0]) * k - ax, dy = line[i][1] - at[1] - ay
      const l2 = dx * dx + dy * dy, t = l2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0
      if (Math.hypot(ax + t * dx, ay + t * dy) < apart) return false
    }
    return true
  })
}

interface Tree {cost: Float64Array; by: Int32Array}
/** The quickest ways from the seeds over the edges that `cost` gives a number for. `into`: towards a node instead. */
function tree(g: RouteGraph, seeds: [node: number, cost: number, edge: number][], cost: (e: number) => number, into?: number[][]): Tree {
  const best = new Float64Array(g.nodes.length).fill(Infinity), by = new Int32Array(g.nodes.length).fill(-1), heap = new Heap()
  const reach = (n: number, c: number, e: number) => { if (c < best[n]) { best[n] = c; by[n] = e; heap.push(c, n) } }
  for (const [n, c, e] of seeds) reach(n, c, e)
  while (heap.size) {
    const [c, n] = heap.pop()
    if (c > best[n]) continue
    if (into) for (const e of into[n]) reach(g.edges[e].from, c + cost(e), e)
    else for (let k = g.outStart[n]; k < g.outStart[n + 1]; k++) reach(g.edges[g.out[k]].to, c + cost(g.out[k]), g.out[k])
  }
  return {cost: best, by}
}

/** The edges of a tree's way to a node (or from it, of a tree that leads to a place). */
function pathOf(g: RouteGraph, {by}: Tree, node: number, on = false): number[] {
  const out: number[] = []
  for (let n = node; by[n] >= 0 && out.length < 2000; n = on ? g.edges[by[n]].to : g.edges[by[n]].from) {
    out.push(by[n])
  }
  return on ? out : out.reverse()
}

/** Everything that stays the same while one group looks for a place. */
class Finder {
  readonly easy: RouteGraph
  readonly hard: RouteGraph
  private readonly max: number
  private readonly closed: ReadonlySet<number>

  constructor(readonly g: RouteGraph, readonly from: LatLon, readonly o: SplitOptions) {
    this.easy = atPace(g, SLOW)
    this.hard = atPace(g, FAST)
    this.max = GRADE_LIMIT[o.limit]
    this.closed = o.closed ?? new Set()
  }

  steep(e: number): boolean { const x = this.g.edges[e]; return x.kind === SKI && x.grade !== null && x.grade > this.max }

  /** What an edge counts in the search, Infinity where it may not go. `pull`: how much more a slope within the limit counts. */
  cost(pull: number | null): (e: number) => number {
    return e => {
      const x = this.g.edges[e]
      if (this.closed.has(e)) return Infinity
      if (x.kind === WALK) return x.up === undefined && x.time <= WALK_EDGE_S ? x.time * ON_FOOT : Infinity
      if (x.kind !== SKI) return Infinity
      if (pull !== null) return x.time * FAST * (this.steep(e) ? 1 : pull)
      return x.grade !== null && x.grade <= this.max ? x.time * SLOW : Infinity
    }
  }

  time(path: number[], pace: number): number {
    return path.reduce((s, e) => s + this.g.edges[e].time * (this.g.edges[e].kind === SKI ? pace : 1), 0)
  }

  foot(path: number[]): number { return path.reduce((s, e) => s + (this.g.edges[e].kind === WALK ? this.g.edges[e].time : 0), 0) }

  /** The steep slopes of `hard` that lie apart from `easy`; null when that is too little for a way of its own. */
  own(hard: number[], easy: number[]): number[] | null {
    const its = new Set(easy)
    if (this.time(hard.filter(e => its.has(e)), FAST) > this.time(hard, FAST) * SHARED) return null
    const own = hard.filter(e => this.steep(e) && !its.has(e) && farFrom(this.g, e, easy))
    return own.reduce((s, e) => s + this.g.edges[e].len, 0) >= OWN_M ? own : null
  }

  plan(kind: WayKind, to: LatLon, stops: LatLon[] = []): Planned {
    return trip(kind === 'easy' ? this.easy : this.hard, this.from, to, kind === 'easy' ? this.o.limit : 'fastest', {avoid: this.closed, stops, through: true})
  }

  /** The harder way as the phones will plan it: with the fewest points of `own` that give a way of that kind. */
  through(to: LatLon, own: number[], easy: number[], before: LatLon[] = []): {way: RouteOk; via: LatLon[]} | null {
    const longest = [...own].sort((a, b) => this.g.edges[b].len - this.g.edges[a].len)
    const tried = new Set<string>()
    for (const n of [1, 2, 3]) {
      const via = [...before, ...own.filter(e => longest.indexOf(e) < n).map(e => latLon(pointAt(this.g, e, 0.5)))]
      if (tried.has(String(via))) break
      tried.add(String(via))
      const {result: r, used} = this.plan('hard', to, via)
      if (r.ok && r.lifts === (before.length ? 1 : 0) && walked(r) <= WALK_S && this.own([...used.keys()], easy)) return {way: r, via}
    }
    return null
  }
}

/** Where the group starts: the nodes around it, and the ends of the slopes that it stands on. */
function startsOf(g: RouteGraph, from: LatLon, closed?: ReadonlySet<number>): [number, number, number][] {
  const here: LonLat = [from[1], from[0]], out: [number, number, number][] = []
  g.nodes.forEach((n, i) => { const d = metres(here, n); if (d <= START_M) out.push([i, d * ON_FOOT, -1]) })
  for (const {edge, along} of edgesNear(g, from, START_M / 2)) {
    const e = g.edges[edge]
    if (e.kind === SKI && !closed?.has(edge) && along > START_M && e.len - along > START_M) out.push([e.to, e.time * (1 - along / e.len), -1])
  }
  if (out.length) return out
  const s = snap(g, from)
  return !s ? [] : 'node' in s ? [[s.node, s.dist * ON_FOOT, -1]] : [[g.edges[s.edge].to, g.edges[s.edge].time * (1 - s.frac), -1]]
}

/** The places for a group at `from`, the one where nobody waits long first. `g`: without the ungroomed routes (ways.ts, groomed). Every turn is some work: it gives a place, or
 *  null where the planner's own ways turned out not to be of the two kinds. */
export function* splitPlaces(g: RouteGraph, from: LatLon, o: SplitOptions): Generator<SplitPlace | null, void> {
  const f = new Finder(g, from, o), closed = o.closed
  const seeds = startsOf(g, from, closed)
  if (!seeds.length) return
  const easy = tree(g, seeds, f.cost(null)), hards = PULLS.map(p => tree(g, seeds, f.cost(p)))
  interface Found {node: number; lift: string; easy: number[]; own: number[]; easyS: number; gap: number}
  const found: Found[] = []
  const bottoms = new Map<number, string>()
  g.edges.forEach((e, i) => { if (e.kind === LIFT && !e.down && e.name !== null && !closed?.has(i) && !bottoms.has(e.from)) bottoms.set(e.from, e.name) })
  for (const [node, lift] of bottoms) {
    if (easy.cost[node] === Infinity) continue
    const way = pathOf(g, easy, node), easyS = f.time(way, SLOW)
    if (easyS < EASY_MIN_S || easyS > EASY_MAX_S || f.foot(way) > WALK_S) continue
    let best: Found | null = null
    for (const t of hards) {
      if (t.cost[node] === Infinity) continue
      const h = pathOf(g, t, node), gap = easyS - f.time(h, FAST)
      if (f.foot(h) > WALK_S || (best && Math.abs(best.gap) <= Math.abs(gap))) continue
      const own = f.own(h, way)
      if (own) best = {node, lift, easy: way, own, easyS, gap}
    }
    if (best) found.push(best)
  }
  found.sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))
  const taken: LonLat[] = []
  const into: number[][] = g.nodes.map(() => [])
  g.edges.forEach((e, i) => into[e.to].push(i))
  for (const c of found) {
    const spot = g.nodes[c.node]
    if (taken.some(t => metres(t, spot) <= SAME_PLACE_M)) continue
    const at = latLon(spot), e = f.plan('easy', at)
    if (!e.result.ok || e.result.lifts || e.result.total < EASY_MIN_S || walked(e.result) > WALK_S) { yield null; continue }
    const its = [...e.used.keys()], h = f.through(at, c.own, its)
    if (!h) { yield null; continue }
    taken.push(spot)
    const wait = e.result.total - h.way.total
    yield {at, lift: c.lift, limit: o.limit, easy: e.result, hard: h.way, via: h.via,
      lap: o.lifts && wait > WAIT_S ? oneMore(f, c.node, at, its, e.result.total, hards[0], into) : null}
  }
}

/** One more ride that lets the harder way arrive at about the same time. */
function oneMore(f: Finder, node: number, at: LatLon, easy: number[], easyS: number, down: Tree, into: number[][]): Lap | null {
  const {g} = f
  const homes = PULLS.map(p => tree(g, [[node, 0, -1]], f.cost(p), into))
  const tries: {gap: number; lift: number; own: number[]}[] = []
  g.edges.forEach((l, i) => {
    if (l.kind !== LIFT || l.down || l.name === null || f.o.closed?.has(i) || down.cost[l.from] === Infinity) return
    if (metres(g.nodes[l.from], g.nodes[node]) <= SAME_PLACE_M) return // the ride would begin where they meet
    const first = pathOf(g, down, l.from), before = f.time(first, FAST) + l.time
    if (before > easyS || f.foot(first) > WALK_S) return
    for (const home of homes) {
      if (home.cost[l.to] === Infinity) continue
      const rest = pathOf(g, home, l.to, true), gap = Math.abs(easyS - before - f.time(rest, FAST))
      if (gap > WAIT_S || f.foot(rest) > WALK_S) continue
      const its = new Set(easy), own = rest.filter(e => f.steep(e) && !its.has(e) && farFrom(g, e, easy))
      if (own.length) tries.push({gap, lift: i, own})
    }
  })
  tries.sort((a, b) => a.gap - b.gap)
  for (const t of tries.slice(0, LAPS_TRIED)) {
    const l = g.edges[t.lift]
    const h = f.through(at, t.own, easy, [latLon(g.nodes[l.from]), latLon(g.nodes[l.to])])
    if (h && Math.abs(easyS - h.way.total) <= WAIT_S) return {lift: l.name!, via: h.via, hard: h.way}
  }
  return null
}

/** The points of the harder way that still lie ahead: whoever is below one of them does not ride a lift back up to it. */
export function viaAhead(g: RouteGraph, from: LatLon, to: LatLon, via: LatLon[], closed?: ReadonlySet<number>): LatLon[] {
  const lifts = (p: LatLon) => { const {result: r} = trip(g, from, p, 'fastest', {avoid: closed}); return r.ok ? r.lifts : null }
  const up = via.map(lifts), k = up.indexOf(0)
  if (k >= 0) return via.slice(k)
  // From somewhere else a lift is needed either way: then the whole of it. A point that nothing leads to any more is closed.
  return up.includes(null) || lifts(to) !== 0 ? via : []
}

export interface OwnWays extends Record<WayKind, RouteOk | null> {via: LatLon[]}

/** What one phone plans for an agreed place, from where it is and at its owner's speed (`g`, without the ungroomed routes). */
export function planSplit(g: RouteGraph, from: LatLon, to: LatLon, limit: Limit, via: LatLon[], closed?: ReadonlySet<number>): OwnWays {
  const ahead = viaAhead(g, from, to, via, closed)
  const plan = (kind: WayKind) => {
    const {result} = trip(g, from, to, kind === 'easy' ? limit : 'fastest', {avoid: closed, through: true, stops: kind === 'easy' ? [] : ahead})
    return result.ok ? result : null
  }
  return {easy: plan('easy'), hard: plan('hard'), via: ahead}
}

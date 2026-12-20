// The pure parts of the studio timeline and the selected track's outline: the steepness class of every point, as the
// renderer gives it (ski_renderer/src/main.rs `classify`, without the lift database), and the focus lines drawn from them.
import type {Feature, FeatureCollection, LineString} from 'geojson'
import {PISTE_LIMITS} from '../legend'
import type {Edits} from './api'
import {applyEdits} from './edits'
import type {Draft} from './trackTools'

/** [lat, lon, ele | null, t | null], as the stored pieces. */
export type TrackPoint = (number | null)[]

/** Class of a climbing point (gradient above UPHILL_GRADIENT); 0..7 are the piste shades. */
export const CLIMB_CLASS = 8
const EARTH_RADIUS = 6371000
/** As the renderer's GRADIENT_HALF_WINDOW_M, UPHILL_GRADIENT and MAX_PLAUSIBLE_GRADIENT. */
const HALF_WINDOW_M = 30
/** Runs shorter than this are merged into their neighbour, as the renderer's MIN_RUN_M. */
const MIN_RUN_M = 40
const UPHILL_GRADIENT = 0.03
const MAX_PLAUSIBLE_GRADIENT = 1

const rad = (d: number) => d * Math.PI / 180
function metres(a: TrackPoint, b: TrackPoint): number {
  const [la1, lo1, la2, lo2] = [rad(a[0] as number), rad(a[1] as number), rad(b[0] as number), rad(b[1] as number)]
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 0..7: the first legend limit (in %) above the steepness (a ratio, positive downhill). */
function pisteClass(steepness: number): number {
  const i = PISTE_LIMITS.findIndex(limit => steepness < limit / 100)
  return i < 0 ? PISTE_LIMITS.length : i
}

/** The class of every point: the gradient over a ±30 m window against the legend's limits (0..7), 8 for climbing.
 *  A point with an implausible gradient (an elevation glitch) keeps the previous class. */
export function classes(points: TrackPoint[]): number[] {
  const n = points.length
  const cum = [0]
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + metres(points[i - 1], points[i]))
  const ele = (i: number) => (points[i][2] ?? 0)
  const out: number[] = []
  let j = 0, k = 0
  for (let i = 0; i < n; i++) {
    while (cum[i] - cum[j] > HALF_WINDOW_M) j++
    if (k < i) k = i
    while (k + 1 < n && cum[k] - cum[i] < HALF_WINDOW_M) k++
    const span = cum[k] - cum[j]
    const raw = span > 1 ? (ele(k) - ele(j)) / span : 0
    if (Math.abs(raw) > MAX_PLAUSIBLE_GRADIENT) out.push(out.length ? out[out.length - 1] : 0)
    else out.push(raw > UPHILL_GRADIENT ? CLIMB_CLASS : pisteClass(-raw))
  }
  return mergeShortRuns(out, cum)
}

/** The renderer's run_ranges merge: a run under 40 m takes the class of the run before it (the one after, at the
 *  start), three passes. */
function mergeShortRuns(cls: number[], cum: number[]): number[] {
  const out = [...cls]
  for (let pass = 0; pass < 3; pass++) {
    let i = 0
    while (i < out.length) {
      let e = i
      while (e + 1 < out.length && out[e + 1] === out[i]) e++
      const repl = i > 0 ? out[i - 1] : e + 1 < out.length ? out[e + 1] : null
      if (cum[e] - cum[i] < MIN_RUN_M && repl !== null) out.fill(repl, i, e + 1)
      i = e + 1
    }
  }
  return out
}

/** One LineString per run of equal class and equal removed state, as [lon, lat]; neighbouring runs share their
 *  boundary point. `removed` are inclusive point index ranges. */
export function focusFeatures(points: TrackPoint[], removed: [number, number][]): FeatureCollection<LineString> {
  const cls = classes(points)
  const gone = (i: number) => removed.some(([a, b]) => a <= i && i <= b)
  const features: Feature<LineString>[] = []
  let s = 0
  for (let i = 1; i <= points.length; i++) {
    if (i < points.length && cls[i] === cls[s] && gone(i) === gone(s)) continue
    const e = Math.min(i, points.length - 1)
    if (e > s) {
      features.push({type: 'Feature', properties: {c: cls[s], removed: gone(s)}, geometry: {type: 'LineString',
        coordinates: points.slice(s, e + 1).map(p => [p[1] as number, p[0] as number])}})
    }
    s = i
  }
  return {type: 'FeatureCollection', features}
}

/** Per piece, the inclusive point index ranges the edits take away. */
export function removedRanges(pieces: TrackPoint[][], edits: Edits | null): [number, number][][] {
  const kept = pieces.map(p => p.map(() => false))
  let base = 0
  const flat = pieces.map(p => { const r = p.map((_, j) => base + j); base += p.length; return r })
  const at = new Map<number, [number, number]>()
  flat.forEach((r, k) => r.forEach((i, j) => at.set(i, [k, j])))
  for (const [, run] of applyEdits(flat, edits)) for (const i of run) { const [k, j] = at.get(i)!; kept[k][j] = true }
  return kept.map(flags => {
    const out: [number, number][] = []
    flags.forEach((keep, j) => {
      if (keep) return
      const last = out[out.length - 1]
      if (last && last[1] === j - 1) last[1] = j
      else out.push([j, j])
    })
    return out
  })
}

/** The selected track on the map: each stored piece its own lines (pieces are never joined), classed and marked
 *  removed where the edits take points away. */
export function trackFocusCollection(pieces: TrackPoint[][], edits: Edits | null, id: string): FeatureCollection<LineString> {
  const ranges = removedRanges(pieces, edits)
  const features = pieces.flatMap((piece, k) => focusFeatures(piece, ranges[k]).features)
  return {type: 'FeatureCollection', features: features.map(f => ({...f, properties: {...f.properties, id}}))}
}

/** As day/tracks.py JUMP_MS and M_DEG: a step faster than this many m/s is a jump (nobody skis it). */
export const JUMP_MS = 55
const M_DEG = 111_195

/** The length of the step from a to b in metres, as the server measures it (flat, longitude scaled by cos(lat)). */
function stepMetres(a: TrackPoint, b: TrackPoint): number {
  const dy = ((b[0] as number) - (a[0] as number)) * M_DEG
  const dx = ((b[1] as number) - (a[1] as number)) * M_DEG * Math.cos(rad(((a[0] as number) + (b[0] as number)) / 2))
  return Math.hypot(dx, dy)
}
const seconds = (a: TrackPoint, b: TrackPoint) => a[3] !== null && a[3] !== undefined && b[3] !== null && b[3] !== undefined ? b[3] - a[3] : 0

/** Some point carries a time; an archive file has none. */
export const hasTimes = (points: TrackPoint[]): boolean => points.some(p => p[3] !== null && p[3] !== undefined)

/** The speed at every point: the step that ends there, in m/s (the first point takes the second's). A step with
 *  no time step counts 0. With no times at all it is the metres per index step, and the lane says "no times". */
export function speeds(points: TrackPoint[]): number[] {
  if (points.length < 2) return points.map(() => 0)
  const timed = hasTimes(points)
  const out = [0]
  for (let i = 1; i < points.length; i++) {
    const m = stepMetres(points[i - 1], points[i])
    const dt = seconds(points[i - 1], points[i])
    out.push(!timed ? m : dt > 0 ? m / dt : 0)
  }
  out[0] = out[1]
  return out
}

/** The steps faster than 55 m/s, the server's "jump" warning: from point `from` to point `to`. `pieceStarts` are
 *  the flat indices where a stored piece begins; the join to the piece before is not a step. */
export function jumps(points: TrackPoint[], pieceStarts: number[] = []): {from: number; to: number}[] {
  const out: {from: number; to: number}[] = []
  for (let i = 1; i < points.length; i++) {
    if (pieceStarts.includes(i)) continue
    const dt = seconds(points[i - 1], points[i])
    if (dt > 0 && stepMetres(points[i - 1], points[i]) / dt > JUMP_MS) out.push({from: i - 1, to: i})
  }
  return out
}

/** The point index under pixel `x` of a lane `width` wide with `n` points, clamped to the track. */
export function xToIndex(x: number, width: number, n: number): number {
  if (n <= 1 || width <= 0) return 0
  return Math.min(n - 1, Math.max(0, Math.round(x / width * (n - 1))))
}
export function indexToX(i: number, width: number, n: number): number {
  return n <= 1 ? 0 : i / (n - 1) * width
}

export type HandleKey = keyof Draft

/** Move one handle of the draft to point `index`: it stays inside the track, the trim handles keep their order,
 *  and the selected range stays between them. */
export function dragHandle(d: Draft, key: HandleKey, index: number, n: number): Draft {
  const i = Math.round(index)
  const clamp = (lo: number, hi: number) => Math.min(hi, Math.max(lo, i))
  switch (key) {
    case 'start': return {...d, start: clamp(0, d.end)}
    case 'end': return {...d, end: clamp(d.start, n - 1)}
    case 'cutFrom': return {...d, cutFrom: clamp(d.start, d.cutTo)}
    default: return {...d, cutTo: clamp(d.cutFrom, d.end)}
  }
}

/** "Cut this jump": the selected range becomes the two points of the jump, kept inside the trim. A jump outside
 *  the trim leaves the draft as it is. */
export function cutJumpDraft(d: Draft, j: {from: number; to: number}): Draft {
  const cutFrom = Math.max(j.from, d.start), cutTo = Math.min(j.to, d.end)
  return cutFrom > cutTo ? d : {...d, cutFrom, cutTo}
}

/** N: the jump after the scrub position when there is one, else after `current` (an index into the list); the
 *  first when none is current, round to the first at the end. */
export function nextJump(list: {from: number; to: number}[], current: number | null, scrub: number | null = null): number | null {
  if (list.length === 0) return null
  if (scrub !== null) {
    const i = list.findIndex(j => j.from > scrub)
    return i < 0 ? 0 : i
  }
  return current === null ? 0 : (current + 1) % list.length
}

/** What the saved edits take away of the whole track, as inclusive flat index ranges. */
export function removedFlat(pieces: TrackPoint[][], edits: Edits | null): [number, number][] {
  let base = 0
  return removedRanges(pieces, edits).flatMap((ranges, k) => {
    const at = base
    base += pieces[k].length
    return ranges.map(([a, b]): [number, number] => [a + at, b + at])
  })
}

/** The jumps still in the track: one with a point the saved edits take away is gone. `removed` are sorted flat ranges. */
export function liveJumps(points: TrackPoint[], pieceStarts: number[], removed: [number, number][]): {from: number; to: number}[] {
  const gone = (i: number) => removed.some(([a, b]) => a <= i && i <= b)
  return jumps(points, pieceStarts).filter(j => !gone(j.from) && !gone(j.to))
}

/** The jump "Cut this jump" acts on. `pinned` is the first point of the jump N went to; it holds while that jump is
 *  still in the list, unless the last scrub position is near a different jump, which then takes over. With nothing
 *  pinned (or the pinned jump gone) it is the jump nearest the last scrub position within `reach` points, or none. */
export function nearJump(list: {from: number; to: number}[], pinned: number | null, scrub: number | null, reach: number): number | null {
  let best: number | null = null, bestD = reach + 1
  if (scrub !== null) {
    list.forEach((j, k) => {
      const d = scrub < j.from ? j.from - scrub : scrub > j.to ? scrub - j.to : 0
      if (d < bestD) { bestD = d; best = k }
    })
  }
  const held = pinned === null ? -1 : list.findIndex(j => j.from === pinned)
  return best !== null ? best : held >= 0 ? held : null
}

/** What the scrub line says at point `i`: time since the first point and the speed, or, with no times, the
 *  distance since the first point. */
export function scrubLabel(points: TrackPoint[], i: number): string {
  if (points.length === 0) return ''
  const at = Math.min(points.length - 1, Math.max(0, i))
  if (!hasTimes(points)) {
    let m = 0
    for (let k = 1; k <= at; k++) m += stepMetres(points[k - 1], points[k])
    return `${Math.round(m)} m`
  }
  const first = points.find(p => p[3] !== null && p[3] !== undefined)![3] as number
  const t = points[at][3]
  const sec = t !== null && t !== undefined ? Math.max(0, Math.round(t - first)) : 0
  const kmh = Math.round(speeds(points)[at] * 3.6)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} · ${kmh} km/h`
}

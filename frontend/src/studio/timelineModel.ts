// The pure parts of the studio timeline and the selected track's outline: the steepness class of every point, as the
// renderer gives it (ski_renderer/src/main.rs `classify`, without the lift database), and the focus lines drawn from them.
import type {Feature, FeatureCollection, LineString} from 'geojson'
import {PISTE_LIMITS} from '../legend'
import type {Edits} from './api'
import {applyEdits} from './edits'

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

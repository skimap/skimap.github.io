// The pure parts of the studio timeline and the selected track's outline: the steepness class of every point, as the
// renderer gives it (ski_renderer/src/main.rs `classify`, without the lift database), and the focus lines drawn from them.
import type {Feature, FeatureCollection, LineString} from 'geojson'
import {PISTE_LIMITS} from '../legend'

/** [lat, lon, ele | null, t | null], as the stored pieces. */
export type TrackPoint = (number | null)[]

/** Class of a climbing point (gradient above UPHILL_GRADIENT); 0..7 are the piste shades. */
export const CLIMB_CLASS = 8
const EARTH_RADIUS = 6371000
/** As the renderer's GRADIENT_HALF_WINDOW_M, UPHILL_GRADIENT and MAX_PLAUSIBLE_GRADIENT. */
const HALF_WINDOW_M = 30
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

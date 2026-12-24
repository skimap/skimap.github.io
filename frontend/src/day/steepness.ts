// A recorded run in the steepness colours of the map. The same measuring as the renderer's `classify` and
// `run_ranges` (ski_renderer/src/main.rs), so a day looks before it is added as it will on the map after the build.
import {PISTE_LEGEND, PISTE_LIMITS, RISE_COLOR} from '../legend'
import {dist, type Pt} from './clean'

/** The slope at a point is measured over this many metres to each side: heights of a phone are too rough for less. */
const HALF_WINDOW_M = 30
/** A shorter stretch takes the colour of the one before it. */
const MIN_RUN_M = 40
/** Climbing more than this is uphill. */
const UPHILL = 0.03
/** Steeper than 45 degrees is a mistake in the heights, not ground: the colour before it goes on. */
const MAX_PLAUSIBLE = 1

const COLORS = [...PISTE_LEGEND.flatMap(g => g.items.map(i => i.color)), RISE_COLOR]
const RISE = COLORS.length - 1

export interface SteepRun { color: string; /** lon, lat */ coords: [number, number][] }

function classes(p: Pt[], cum: number[]): number[] {
  const out: number[] = []
  let j = 0, k = 0
  for (let i = 0; i < p.length; i++) {
    while (cum[i] - cum[j] > HALF_WINDOW_M) j++
    k = Math.max(k, i)
    while (k + 1 < p.length && cum[k] - cum[i] < HALF_WINDOW_M) k++
    const span = cum[k] - cum[j]
    const rise = span > 1 ? (p[k][2] - p[j][2]) / span : 0
    if (!(Math.abs(rise) <= MAX_PLAUSIBLE)) { out.push(i ? out[i - 1] : 0); continue } // also without heights
    const above = PISTE_LIMITS.findIndex(limit => -rise < limit / 100)
    out.push(rise > UPHILL ? RISE : above < 0 ? PISTE_LIMITS.length : above)
  }
  return out
}

/** The run cut where its colour changes, from the top; neighbours share the point between them. */
export function steepRuns(p: Pt[]): SteepRun[] {
  const cum = [0]
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + dist(p[i - 1], p[i]))
  const c = classes(p, cum)
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < c.length;) {
    let e = i
    while (e + 1 < c.length && c[e + 1] === c[i]) e++
    const other = i > 0 ? c[i - 1] : c[e + 1]
    if (cum[e] - cum[i] < MIN_RUN_M && other !== undefined) c.fill(other, i, e + 1)
    i = e + 1
  }
  const out: SteepRun[] = []
  for (let s = 0, i = 1; i <= p.length; i++) {
    if (i < p.length && c[i] === c[s]) continue
    const e = Math.min(i, p.length - 1)
    if (e > s) out.push({color: COLORS[c[s]], coords: p.slice(s, e + 1).map(q => [q[1], q[0]])})
    s = i
  }
  return out
}

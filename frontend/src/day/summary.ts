// The numbers of a ski day, in the preview and on the card of an added day, worked out on the phone from the cleaned parts.
import {dist, type CleanResult, type Part, type Pt, type ResortList} from './clean'

export const RESORT_RADIUS_M = 15_000
/** The long list also holds single lifts, so a name from it must be this near, and the only one. */
const ONLY_RADIUS_M = 4_000

/** The steepest stretch is measured over this length. A whole run's average hides its steep part, and over 100 m the
 *  heights of a phone are still too rough (one of 19 old recordings came out at 90 %). */
const STEEP_M = 200
/** Steeper than 45 degrees over that length is a mistake in the heights (as in steepness.ts). */
const MAX_PLAUSIBLE = 1

export interface DaySummary {
  resort: string | null
  descents: number
  /** metres, summed over the parts */
  totalDrop: number
  /** metres */
  longest: number
  /** percent: the steepest 200 m of the day; a shorter run counts whole */
  steepest: number
}

/** Points as the day server sends them, with the drop and length of every part. */
export function partsOf(pieces: Pt[][]): Part[] {
  return pieces.filter(p => p.length > 1).map(points => {
    let length = 0
    for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i])
    return {points, drop: points[0][2] - points[points.length - 1][2], length}
  })
}

/** Drop over length of the steepest STEEP_M of a run. */
function steepestStretch({points: p, drop, length}: Part): number {
  if (length < STEEP_M) return length > 0 ? drop / length : 0
  const cum = [0]
  let best = 0
  for (let i = 1, j = 0; i < p.length; i++) {
    cum.push(cum[i - 1] + dist(p[i - 1], p[i]))
    while (cum[i] - cum[j + 1] >= STEEP_M) j++
    const span = cum[i] - cum[j], grade = (p[j][2] - p[i][2]) / span
    if (span >= STEEP_M && grade <= MAX_PLAUSIBLE) best = Math.max(best, grade)
  }
  return best
}

export function summarize(result: Pick<CleanResult, 'parts'>, resortName: string | null): DaySummary {
  let totalDrop = 0
  let longest = 0
  let steepest = 0
  for (const p of result.parts) {
    totalDrop += p.drop
    longest = Math.max(longest, p.length)
    steepest = Math.max(steepest, steepestStretch(p))
  }
  return {
    resort: resortName,
    descents: result.parts.length,
    totalDrop: Math.round(totalDrop),
    longest: Math.round(longest),
    steepest: Math.round(steepest * 100),
  }
}

/** The resort nearest the first point of the first part, if one lies within 15 km. */
export function nearestResort(result: CleanResult, resorts: Record<string, [number, number]>): string | null {
  const first = result.parts[0]?.points[0]
  if (!first) return null
  let best: string | null = null
  let bestD = RESORT_RADIUS_M
  for (const [name, [lat, lon]] of Object.entries(resorts)) {
    const d = dist(first, [lat, lon, 0, 0] as Pt)
    if (d <= bestD) { best = name; bestD = d }
  }
  return best
}

/** The one name of the long resort list (day/resorts.json) near the first point: for a day in an area that is not on the
 *  map yet. Null when none is near, or when it could be more than one. */
export function onlyResortNear(result: CleanResult, centres: ResortList): string | null {
  const first = result.parts[0]?.points[0]
  if (!first) return null
  const near = new Set(centres.filter(([, lat, lon]) => dist(first, [lat, lon, 0, 0] as Pt) <= ONLY_RADIUS_M).map(([name]) => name))
  return near.size === 1 ? [...near][0] : null
}

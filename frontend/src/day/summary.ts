// The numbers shown on the day preview, worked out on the phone from the cleaned parts.
import {dist, type CleanResult, type Pt, type ResortList} from './clean'

export const RESORT_RADIUS_M = 15_000
/** The long list also holds single lifts, so a name from it must be this near, and the only one. */
const ONLY_RADIUS_M = 4_000

export interface DaySummary {
  resort: string | null
  descents: number
  /** metres, summed over the parts */
  totalDrop: number
  /** metres */
  longest: number
  /** percent: the steepest part's drop over its length */
  steepestAvg: number
}

export function summarize(result: CleanResult, resortName: string | null): DaySummary {
  let totalDrop = 0
  let longest = 0
  let steepest = 0
  for (const p of result.parts) {
    totalDrop += p.drop
    longest = Math.max(longest, p.length)
    if (p.length > 0) steepest = Math.max(steepest, p.drop / p.length)
  }
  return {
    resort: resortName,
    descents: result.parts.length,
    totalDrop: Math.round(totalDrop),
    longest: Math.round(longest),
    steepestAvg: Math.round(steepest * 100),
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

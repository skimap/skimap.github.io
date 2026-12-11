// The numbers shown on the day preview, worked out on the phone from the cleaned parts.
import {dist, type CleanResult, type Pt} from './clean'

export const RESORT_RADIUS_M = 15_000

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

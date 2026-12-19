// studio.json: the slope sections the build drew, how each saved decision matched, and when the
// day server's export was taken (epoch seconds).
import type {MultiPolygon, Polygon} from 'geojson'
import {tileUrl, type Manifest} from '../map/manifest'
import {loadSegmentStats, type SegmentStats} from '../map/segments'

export interface StudioSegment {
  shape: Polygon | MultiPolygon
  resort: string | null
  low: boolean
  hidden: boolean
  stats?: SegmentStats
}
export interface DecisionStatus { seg: string | null; score: number; status: 'applied' | 'drift' | 'lost' }
export interface StudioData {
  segments: Record<string, StudioSegment>
  decisions: Record<string, DecisionStatus>
  exported: number | null
}

const EMPTY = (): StudioData => ({segments: {}, decisions: {}, exported: null})

/** An older manifest has no studio.json: empty data. A failed fetch throws. */
export async function loadStudioData(m: Manifest, fetchFn: typeof fetch = fetch): Promise<StudioData> {
  if (!m.studio) return EMPTY()
  const res = await fetchFn(tileUrl(m, 'studio'))
  if (!res.ok) throw new Error(`studio.json: HTTP ${res.status}`)
  const j = await res.json()
  return {
    segments: j?.segments ?? {},
    decisions: j?.decisions ?? {},
    exported: typeof j?.exported === 'number' ? j.exported : null,
  }
}

/** When the build the map shows was made: the day server's export time (R6), else the manifest's `built`. */
export const builtIsoOf = (m: Manifest, data: StudioData): string =>
  data.exported !== null ? new Date(data.exported * 1000).toISOString() : m.built

/** The published stats of every slope section (the studio.json entries only carry them for hidden ones).
 *  None, or a failed load, gives an empty map: the studio falls back to the entry's own stats. */
export async function loadPublishedStats(m: Manifest, fetchFn: typeof fetch = fetch): Promise<Record<string, SegmentStats>> {
  if (!m.segstats) return {}
  try { return await loadSegmentStats(tileUrl(m, 'segstats'), fetchFn) } catch (e) { console.error(e); return {} }
}

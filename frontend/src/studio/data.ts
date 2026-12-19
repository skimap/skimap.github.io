// studio.json: the slope sections the build drew, how each saved decision matched, and when the
// day server's export was taken (epoch seconds).
import type {MultiPolygon, Polygon} from 'geojson'
import {tileUrl, type Manifest} from '../map/manifest'
import type {SegmentStats} from '../map/segments'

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

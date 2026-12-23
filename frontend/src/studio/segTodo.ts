// The slope sections that wait for a person: reported, drifted from where a decision was made, or
// drawn with low confidence and not yet decided.
import type {ReportedItem} from '../day/client'
import {ofShownSections} from '../map/manifest'
import type {DecisionRow} from './api'
import type {StudioData} from './data'

export interface SegTodoItem {
  seg: string | null
  decision: string | null
  reason: 'reported' | 'drift' | 'low'
  resort: string | null
}

/** The decision for a section: one made on a build that showed these sections (ofShownSections) wins over one
 *  the build matched to it. Of several, a hide, as the map takes the section off for any; then the latest. */
export function decisionFor(seg: string, data: StudioData, decisions: DecisionRow[], version: string,
  path?: string): DecisionRow | null {
  const made = decisions.filter(d => d.seg === seg && ofShownSections(d.version, version, path))
    .sort((a, b) => Number(b.hide) - Number(a.hide) || b.changed - a.changed)
  return made[0] ?? decisions.find(d => data.decisions[d.id]?.seg === seg) ?? null
}

const ORDER = {reported: 0, drift: 1, low: 2} as const

export function segmentTodo(data: StudioData, decisions: DecisionRow[], reports: ReportedItem[],
  builtIso: string, version: string, path?: string): SegTodoItem[] {
  const built = Date.parse(builtIso) / 1000
  const items = new Map<string, SegTodoItem>()
  for (const r of reports) {
    if (r.kind !== 'segment' || !data.segments[r.target]) continue
    items.set(r.target, {seg: r.target, decision: decisionFor(r.target, data, decisions, version, path)?.id ?? null,
      reason: 'reported', resort: data.segments[r.target].resort})
  }
  for (const d of decisions) {
    const st = data.decisions[d.id]
    if (!st || st.status === 'applied' || d.changed > built || (st.seg !== null && items.has(st.seg))) continue
    items.set(st.seg ?? `decision:${d.id}`, {seg: st.seg, decision: d.id, reason: 'drift', resort: d.resort})
  }
  for (const [id, s] of Object.entries(data.segments)) {
    if (!s.low || items.has(id) || decisionFor(id, data, decisions, version, path)) continue
    items.set(id, {seg: id, decision: null, reason: 'low', resort: s.resort})
  }
  return [...items.values()].sort((a, b) =>
    ORDER[a.reason] - ORDER[b.reason] || (a.seg ?? '').localeCompare(b.seg ?? ''))
}

export function segmentCounts(items: SegTodoItem[]): Map<string | null, number> {
  const out = new Map<string | null, number>()
  for (const i of items) out.set(i.resort, (out.get(i.resort) ?? 0) + 1)
  return out
}

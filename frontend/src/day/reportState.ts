// What the report and owner sheets show for each outcome, as pure functions so every path is testable.
import type {DayResult} from './client'
import type {DescentStats} from '../map/descents'

export type ReportKind = 'descent' | 'segment' | 'track'

export const REASONS: Record<ReportKind, readonly string[]> = {
  descent: ['not_skiing', 'gps_error', 'wrong_place', 'duplicate'],
  segment: ['wrong_steepness', 'not_a_run', 'other'],
  track: ['not_skiing', 'gps_error', 'wrong_place', 'duplicate'],
}

/** The track a descent's file belongs to, as reports name it: a visitor's upload ("day-abc-1.gpx" gives
 * "day-abc") or an archive file's name without ".gpx". */
export function trackOf(file: string): string {
  const day = /^(day-.+)-\d+\.gpx$/.exec(file)
  if (day) return day[1]
  return file.replace(/\.gpx$/i, '')
}

export const isVisitorTrack = (track: string) => track.startsWith('day-')

/** The hidden-set names of a visitor track's parts (all of them go when it is reported); none for an archive track. */
export function trackFiles(track: string, stats: DescentStats[]): string[] {
  if (!isVisitorTrack(track)) return []
  const names = new Set<string>()
  for (const s of stats) if (trackOf(s.file) === track) names.add(s.file.replace(/\.gpx$/, ''))
  return [...names]
}

export interface SegmentTrack { track: string; date: string | null; descents: number; ids: number[] }

/** The tracks behind a segment's descents: one row each, newest dated first, visitors' undated tracks last. */
export function segmentTracks(ids: number[], stats: Map<number, DescentStats>): SegmentTrack[] {
  const rows = new Map<string, SegmentTrack>()
  for (const id of ids) {
    const s = stats.get(id)
    if (!s) continue
    const track = trackOf(s.file)
    const row = rows.get(track)
    if (row) { row.descents += 1; row.ids.push(id) }
    else rows.set(track, {track, date: s.date, descents: 1, ids: [id]})
  }
  return [...rows.values()].sort((a, b) =>
    (b.date ?? '').localeCompare(a.date ?? '') || a.track.localeCompare(b.track))
}

/** The part id behind a descent record's file ("day-abc-1.gpx" gives "abc-1"); null for an archive descent. */
export function descentTarget(file: string): string | null {
  const m = /^day-(.+)\.gpx$/.exec(file)
  return m ? m[1] : null
}

/** The file name the hidden set uses for a part id ("abc-1" gives "day-abc-1"). */
export const hiddenFile = (target: string) => `day-${target}`

export type ReportProblem = 'already_reported' | 'report_limit' | 'not_reportable' | 'sign_in' | 'offline' | 'failed'
/** `queued`: nothing is hidden yet, the owner looks at it first. */
export interface ReportOutcome { done: boolean; queued?: boolean; problem: ReportProblem | null; clearToken: boolean }

export function afterReport(r: DayResult<{queued?: boolean} | undefined>): ReportOutcome {
  if (r.ok) return {done: true, queued: r.data?.queued === true, problem: null, clearToken: false}
  const no = (problem: ReportProblem, clearToken = false): ReportOutcome => ({done: false, problem, clearToken})
  if (r.status === 'offline') return no('offline')
  if (r.status === 401) return no('sign_in', true)
  if (r.status === 429) return no('report_limit')
  if (r.status === 409) return no(r.code === 'not_reportable' ? 'not_reportable' : 'already_reported')
  return no('failed')
}

export type AdminProblem = 'action' | 'sign_in'
export interface AdminOutcome { problem: AdminProblem | null; clearToken: boolean; refresh: boolean }

/** After a restore, mark-official or delete: the list refreshes whenever the server's state may have changed. */
export function afterAdminAction(r: DayResult<void>): AdminOutcome {
  if (r.ok || r.status === 404) return {problem: null, clearToken: false, refresh: true}
  if (r.status === 401) return {problem: 'sign_in', clearToken: true, refresh: false}
  return {problem: 'action', clearToken: false, refresh: false}
}

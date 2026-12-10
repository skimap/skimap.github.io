// What the report and owner sheets show for each outcome, as pure functions so every path is testable.
import type {DayResult} from './client'

export type ReportKind = 'descent' | 'segment'

export const REASONS: Record<ReportKind, readonly string[]> = {
  descent: ['not_skiing', 'gps_error', 'wrong_place', 'duplicate'],
  segment: ['wrong_steepness', 'not_a_run', 'other'],
}

/** The part id behind a descent record's file ("day-abc-1.gpx" gives "abc-1"); null for an archive descent. */
export function descentTarget(file: string): string | null {
  const m = /^day-(.+)\.gpx$/.exec(file)
  return m ? m[1] : null
}

/** The file name the hidden set uses for a part id ("abc-1" gives "day-abc-1"). */
export const hiddenFile = (target: string) => `day-${target}`

export type ReportProblem = 'already_reported' | 'report_limit' | 'not_reportable' | 'sign_in' | 'offline' | 'failed'
export interface ReportOutcome { done: boolean; problem: ReportProblem | null; clearToken: boolean }

export function afterReport(r: DayResult<void>): ReportOutcome {
  if (r.ok) return {done: true, problem: null, clearToken: false}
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

// What the card says after a name was sent.
import type {DayResult} from './client'

export type SuggestProblem = 'already_named' | 'limit' | 'full' | 'bad_name' | 'sign_in' | 'offline' | 'failed'
export interface SuggestOutcome { done: boolean; problem: SuggestProblem | null; clearToken: boolean }

const BY_CODE: Record<string, SuggestProblem> = {already_named: 'already_named', name_limit: 'limit', names_full: 'full', bad_name: 'bad_name'}

export function afterSuggest(r: DayResult<void>): SuggestOutcome {
  if (r.ok) return {done: true, problem: null, clearToken: false}
  if (r.status === 'offline') return {done: false, problem: 'offline', clearToken: false}
  if (r.status === 401) return {done: false, problem: 'sign_in', clearToken: true}
  return {done: false, problem: BY_CODE[r.code ?? ''] ?? 'failed', clearToken: false}
}

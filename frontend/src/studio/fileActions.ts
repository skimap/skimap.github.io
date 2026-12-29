// What the buttons of the file card do: which files an action applies to, and which server calls it makes.
import type {BatchAction} from './api'
import type {Row} from './listModel'

export type BarAction = 'approve' | 'bin' | 'hide' | 'official' | 'unofficial'
/** The actions as the server names them. */
export const SERVER_ACTION = {
  approve: 'accept', bin: 'bin', hide: 'hide', official: 'official', unofficial: 'unofficial',
} as const satisfies Record<BarAction, BatchAction>

/** Whether an action changes anything on this file: a binned file takes none; an approved one is not approved again. */
export function applies(action: BarAction, r: Row): boolean {
  if (r.state === 'bin') return false
  switch (action) {
    case 'approve': return !r.checked
    case 'bin': return true
    case 'hide': return !r.hidden
    case 'official': return !r.official || r.hidden
    case 'unofficial': return !!r.official
  }
}

/** Which call an action makes: one file's Approve or Bin has its own route; Hide, Official and Unofficial (which have
 *  no single-file route for an unreported file) and anything on several files are one batch. */
export function callFor(action: BarAction, count: number): 'track' | 'batch' {
  return count === 1 && (action === 'approve' || action === 'bin') ? 'track' : 'batch'
}

/** The files an action acts on: the ticked ones, or the open file when none is ticked. */
export function targetsOf(rows: Row[], selection: string[], current: Row | null): Row[] {
  if (selection.length === 0) return current ? [current] : []
  const wanted = new Set(selection)
  return rows.filter(r => wanted.has(r.id))
}

/** What the Official switch shows for these files: on only when all of them have the mark. */
export const markOf = (rows: Row[]): boolean => rows.length > 0 && rows.every(r => !!r.official)

/** The actions that put a hidden file back on the map. Approving does it for a ski day; for an archive file only
 *  Official does, so the mark is taken off again when the file did not have it. */
export function showSteps(r: Row): BatchAction[] {
  if (r.source === 'day') return ['accept']
  return r.official ? ['official'] : ['official', 'unofficial']
}

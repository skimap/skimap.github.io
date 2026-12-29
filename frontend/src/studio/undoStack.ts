// Undo walks back this editor's own changes only: each change the server logs pushes its log row id (a change
// of several rows pushes them as one entry), Z takes the newest one.
const MAX = 50

export type UndoEntry = number | number[]

export const pushUndo = (stack: readonly UndoEntry[], log: UndoEntry | null | undefined): UndoEntry[] => {
  const entry = Array.isArray(log) && log.length < 2 ? log[0] : log
  return entry === null || entry === undefined ? [...stack] : [...stack, entry].slice(-MAX)
}

/** After an undo attempt: a done undo, a row that is already undone or gone, and one refused because the files
 *  changed since (it can never go through) leave the stack, so Z reaches the older entries; a network failure
 *  keeps it, so the editor can try again. */
export const afterUndo = (stack: readonly UndoEntry[], outcome: 'ok' | string | undefined): UndoEntry[] =>
  outcome === 'ok' || outcome === 'already_undone' || outcome === 'gone' || outcome === 'changed_since' ? stack.slice(0, -1) : [...stack]

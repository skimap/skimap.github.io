// Undo walks back this editor's own changes only: each change the server logs pushes its log row id,
// Z takes the newest one.
const MAX = 50

export const pushUndo = (stack: readonly number[], log: number | null | undefined): number[] =>
  typeof log === 'number' ? [...stack, log].slice(-MAX) : [...stack]

/** After an undo attempt: a done undo, and a row that is already undone or gone, leave the stack; any other
 *  refusal (a newer change on the same files, a network failure) keeps it, so the editor can try again. */
export const afterUndo = (stack: readonly number[], outcome: 'ok' | string | undefined): number[] =>
  outcome === 'ok' || outcome === 'already_undone' || outcome === 'gone' ? stack.slice(0, -1) : [...stack]

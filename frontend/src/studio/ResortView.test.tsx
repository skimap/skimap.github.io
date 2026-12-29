import {expect, it} from 'vitest'
import type {Edits} from './api'
import {cutUndoable, jumpCutBody} from './ResortView'

const stored = null as Edits | null
const jumpDraft = (cutFrom: number, cutTo: number) => ({start: 0, end: 99, cutFrom, cutTo})
it('"Cut this jump" turns the jump into an edits request that cuts exactly it', () => {
  const body = jumpCutBody(stored, {from: 20, to: 30}, jumpDraft(20, 30), 100)
  expect(body?.edits?.cuts).toEqual([[20, 30]])
})
it('sends nothing when the draft does not cover the jump', () => {
  expect(jumpCutBody(stored, {from: 20, to: 30}, jumpDraft(0, 0), 100)).toBeNull()      // empty cut
  expect(jumpCutBody(stored, {from: 20, to: 30}, jumpDraft(10, 30), 100)).toBeNull()    // reaches before the jump
  expect(jumpCutBody(stored, {from: 20, to: 30}, jumpDraft(20, 40), 100)).toBeNull()    // reaches past the jump
})
it('offers Undo after a change only when the server logged it', () => {
  expect(cutUndoable({log: 7})).toBe(true)
  expect(cutUndoable({log: 0})).toBe(true)
  expect(cutUndoable({log: undefined})).toBe(false)
  expect(cutUndoable({log: null})).toBe(false)  // the batch endpoint marks "not logged" with null
})

import {expect, it} from 'vitest'
import {afterUndo, pushUndo, type UndoEntry} from './undoStack'
import {actionProblem} from './trackTools'

it('pushes only the log rows this editor got back, newest last', () => {
  expect(pushUndo([], 4)).toEqual([4]); expect(pushUndo([4], 9)).toEqual([4, 9])
  expect(pushUndo([4], null)).toEqual([4]); expect(pushUndo([4], undefined)).toEqual([4])
})
it('keeps the newest fifty', () => {
  const s = Array.from({length: 50}, (_, i) => i)
  expect(pushUndo(s, 99)).toHaveLength(50); expect(pushUndo(s, 99)[49]).toBe(99); expect(pushUndo(s, 99)[0]).toBe(1)
})
it('repeated undo walks back through the own changes', () => {
  let s: UndoEntry[] = [1, 2, 3]
  s = afterUndo(s, 'ok'); expect(s).toEqual([1, 2])
  s = afterUndo(s, 'ok'); expect(s).toEqual([1])
})
it('a refusal because the files changed since drops that entry, so Z can reach the older ones', () => {
  expect(afterUndo([1, 2], 'changed_since')).toEqual([1])
  expect(afterUndo(afterUndo([1, 2, 3], 'changed_since'), 'ok')).toEqual([1])
})
it('a network failure keeps the stack; an undone or gone row leaves it', () => {
  expect(afterUndo([1, 2], 'offline')).toEqual([1, 2])
  expect(afterUndo([1, 2], 'already_undone')).toEqual([1]); expect(afterUndo([1, 2], 'gone')).toEqual([1])
})
it('says in words why a 409 changed_since undo changed nothing', () => {
  expect(actionProblem('changed_since')).toBe('studio.err.changed_since')
})
it('a change of several log rows is one entry; one with no row at all is none', () => {
  expect(pushUndo([1], [4, 5])).toEqual([1, [4, 5]]); expect(pushUndo([1], [4])).toEqual([1, 4]); expect(pushUndo([1], [])).toEqual([1])
  expect(afterUndo([1, [4, 5]], 'ok')).toEqual([1])
})

import {describe, expect, it} from 'vitest'
import type {TrackRow} from './api'
import type {StudioReport} from './api'
import {actionProblem, cutDraftEdits, cutEdits, draftFor, metaFields, moveHandle, nearestIndex, reportActions, splitKept, trackButtons, trimEdits} from './trackTools'

const P = [[[47, 12, 0, 0], [47, 12.001, 0, 1]], [[47.01, 12, 0, 2], [47.02, 12, 0, 3]]]
it('picks the nearest point across pieces', () => expect(nearestIndex(P, [12, 47.0199])).toBe(3))
it('builds trims and cuts the server accepts', () => {
  expect(trimEdits(null, 0, 3, 4)).toBeNull()
  expect(trimEdits(null, 1, 3, 4)).toEqual({keep: [1, 3], cuts: []})
  expect(cutEdits({keep: [1, 3], cuts: []}, 3, 2)).toEqual({keep: [1, 3], cuts: [[2, 3]]})
  expect(cutEdits({keep: null, cuts: [[5, 6]]}, 1, 2)).toEqual({keep: null, cuts: [[1, 2], [5, 6]]})
})
describe('edit bodies follow normalize_edits', () => {
  it('clamps a new cut to keep', () => {
    expect(cutEdits({keep: [3, 8], cuts: []}, 1, 5)).toEqual({keep: [3, 8], cuts: [[3, 5]]})
    expect(cutEdits({keep: [3, 8], cuts: []}, 6, 20)).toEqual({keep: [3, 8], cuts: [[6, 8]]})
    expect(cutEdits({keep: null, cuts: []}, -2, 4, 10)).toEqual({keep: null, cuts: [[0, 4]]})
    expect(cutEdits({keep: null, cuts: []}, 5, 50, 10)).toEqual({keep: null, cuts: [[5, 9]]})
  })
  it('leaves the edits alone when the cut lies wholly outside keep', () => {
    expect(cutEdits({keep: [3, 8], cuts: []}, 0, 2)).toEqual({keep: [3, 8], cuts: []})
    expect(cutEdits({keep: [3, 8], cuts: []}, 9, 12)).toEqual({keep: [3, 8], cuts: []})
  })
  it('merges overlapping and adjacent cuts', () => {
    expect(cutEdits({keep: null, cuts: [[1, 3]]}, 2, 5)).toEqual({keep: null, cuts: [[1, 5]]})
    expect(cutEdits({keep: null, cuts: [[1, 3]]}, 4, 5)).toEqual({keep: null, cuts: [[1, 5]]})
    expect(cutEdits({keep: null, cuts: [[1, 3], [6, 8]]}, 2, 7)).toEqual({keep: null, cuts: [[1, 8]]})
    expect(cutEdits({keep: null, cuts: [[1, 3]]}, 5, 6)).toEqual({keep: null, cuts: [[1, 3], [5, 6]]})
  })
  it('keeps cuts sorted with a <= b', () => {
    const e = cutEdits({keep: null, cuts: [[8, 9], [1, 2]]}, 5, 4)
    expect(e.cuts).toEqual([[1, 2], [4, 5], [8, 9]])
    for (const [a, b] of e.cuts) expect(a).toBeLessThanOrEqual(b)
  })
  it('drops existing cuts outside a new keep and clamps the ones that straddle it', () => {
    expect(trimEdits({keep: null, cuts: [[1, 2], [5, 6], [9, 10]]}, 4, 8, 12)).toEqual({keep: [4, 8], cuts: [[5, 6]]})
    expect(trimEdits({keep: null, cuts: [[1, 5], [7, 11]]}, 3, 9, 12)).toEqual({keep: [3, 9], cuts: [[3, 5], [7, 9]]})
  })
  it('trims in either order, clamps to the points and returns null for a no-op', () => {
    expect(trimEdits(null, 3, 1, 4)).toEqual({keep: [1, 3], cuts: []})
    expect(trimEdits(null, -5, 99, 4)).toBeNull()
    expect(trimEdits({keep: [1, 2], cuts: []}, 0, 3, 4)).toBeNull()
    expect(trimEdits({keep: null, cuts: [[1, 2]]}, 0, 3, 4)).toEqual({keep: null, cuts: [[1, 2]]})
  })
})
it('starts the draft from the edits or the whole track', () => {
  expect(draftFor(null, 10)).toEqual({start: 0, end: 9, cutFrom: 4, cutTo: 4})
  expect(draftFor({keep: [2, 7], cuts: []}, 10)).toEqual({start: 2, end: 7, cutFrom: 4, cutTo: 4})
})
it('moves the nearest handle to the clicked point', () => {
  const d = {start: 0, end: 9, cutFrom: 4, cutTo: 5}
  expect(moveHandle(d, 1)).toEqual({...d, start: 1})
  expect(moveHandle(d, 8)).toEqual({...d, end: 8})
  expect(moveHandle(d, 3)).toEqual({...d, cutFrom: 3})
  expect(moveHandle({...d, cutFrom: 4, cutTo: 4}, 6)).toEqual({...d, cutFrom: 4, cutTo: 6})
})
it('splits a track into the kept and the removed lines, as [lon, lat]', () => {
  const pieces = [[[10, 1], [20, 2], [30, 3], [40, 4], [50, 5]]]
  const r = splitKept(pieces, {keep: [1, 4], cuts: [[3, 3]]})
  expect(r.kept).toEqual([[[2, 20], [3, 30]]])
  // each removed run reaches the neighbouring kept point, so the red line joins the kept one
  expect(r.removed).toEqual([[[1, 10], [2, 20]], [[3, 30], [4, 40], [5, 50]]])
  expect(splitKept(pieces, null)).toEqual({kept: [pieces[0].map(p => [p[1], p[0]])], removed: []})
})
it.each([
  [{source: 'archive', state: 'unsorted', checked: false}, ['addToMap', 'bin']],
  [{source: 'day', state: 'map', checked: false}, ['accept', 'bin']],
  [{source: 'day', state: 'map', checked: true}, ['bin']],
  [{source: 'day', state: 'bin', checked: false}, ['restore']],
])('buttons for %j', (row, want) => expect(trackButtons(row as TrackRow)).toEqual(want))
it('offers skier and date for archive files only', () => {
  expect(metaFields({source: 'day'} as TrackRow)).toEqual(['resort'])
  expect(metaFields({source: 'archive'} as TrackRow)).toEqual(['resort', 'skier', 'date'])
})
it.each([
  ['in_bin', 'studio.err.in_bin'], ['not_in_bin', 'studio.failed'], ['bad_edits', 'studio.failed'],
  ['nothing_left', 'studio.err.nothing_left'], ['not_editable', 'studio.notEditable'],
  ['bad_meta', 'studio.err.bad_meta'], ['whatever', 'studio.failed'], [undefined, 'studio.failed'],
])('maps the problem %s', (code, key) => expect(actionProblem(code)).toBe(key))

describe('report actions per kind', () => {
  const rep = (p: Partial<StudioReport>) => ({reasons: {}, hidden: false, official: false, ...p}) as StudioReport
  it('visitor day report: hide, mark checked, keep as is', () => {
    expect(reportActions(rep({kind: 'track', target: 'day-ab', archive: false}))).toEqual(['hide', 'official', 'dismiss'])
  })
  it('a hidden visitor track offers restore in place of hide', () => {
    expect(reportActions(rep({kind: 'track', target: 'day-ab', hidden: true}))).toEqual(['restore', 'official', 'dismiss'])
  })
  it('archive track report: hide or restore, keep as is; never official', () => {
    expect(reportActions(rep({kind: 'track', target: 'Mátra 5', archive: true}))).toEqual(['hide', 'dismiss'])
    expect(reportActions(rep({kind: 'track', target: 'Mátra 5', archive: true, hidden: true}))).toEqual(['restore', 'dismiss'])
  })
  it('recorded run report: restore or mark checked only', () => {
    expect(reportActions(rep({kind: 'descent', target: 'ab-1', hidden: true}))).toEqual(['restore', 'official'])
  })
  it('slope section reports belong to the sections list and offer nothing here', () => {
    expect(reportActions(rep({kind: 'segment', target: 's1'}))).toEqual([])
  })
})

it('cut applies the draft trim together with the cut, in one set of edits', () => {
  const stored = {keep: [0, 9], cuts: []} as const
  const d = {start: 2, end: 8, cutFrom: 4, cutTo: 5}
  const e = cutDraftEdits(stored as never, d, 10)
  expect(e).toEqual({keep: [2, 8], cuts: [[4, 5]]})
  // the stored keep alone is not what the preview shows
  expect(e).not.toEqual(cutEdits(stored as never, 4, 5, 10))
})

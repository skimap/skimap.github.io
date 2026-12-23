import {expect, it} from 'vitest'
import type {ReportedItem} from '../day/client'
import type {StudioData} from './data'
import type {DecisionRow} from './api'
import {decisionFor, segmentCounts, segmentTodo} from './segTodo'

const SQ = {type: 'Polygon' as const, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]}
const data: StudioData = {segments: {
  a: {shape: SQ, resort: 'R', low: true, hidden: false}, b: {shape: SQ, resort: 'R', low: false, hidden: false},
  c: {shape: SQ, resort: 'R', low: true, hidden: false}}, decisions: {'d-1': {seg: 'b', score: 0.6, status: 'drift'}}, exported: null}
const d1 = {id: 'd-1', resort: 'R', changed: 100, version: 'v0', seg: 'old'} as DecisionRow
const d2 = {id: 'd-2', resort: 'R', changed: 2_000_000_000, version: 'v1', seg: 'c', accept: true} as DecisionRow

it('lists reported, drifted and low sections once each, skipping decided ones', () => {
  const items = segmentTodo(data, [d1, d2], [{kind: 'segment', target: 'a'} as ReportedItem], '2026-12-19T02:00:00Z', 'v1')
  expect(items).toEqual([
    {seg: 'a', decision: null, reason: 'reported', resort: 'R'},
    {seg: 'b', decision: 'd-1', reason: 'drift', resort: 'R'}])
  expect(segmentCounts(items).get('R')).toBe(2)
})
it('finds the decision for a section', () => {
  expect(decisionFor('c', data, [d1, d2], 'v1')?.id).toBe('d-2')
  expect(decisionFor('b', data, [d1, d2], 'v1')?.id).toBe('d-1')
  expect(decisionFor('a', data, [d1, d2], 'v1')).toBeNull()
})
it('does not ask about a low section decided on a build whose sections are still shown', () => {
  const made = {...d2, id: 'd-3', seg: 'a', version: '20261202-0300-abc'} as DecisionRow
  const live = '20261203-0300-abc'
  const segs = (path?: string) => segmentTodo(data, [made], [], '2026-12-19T02:00:00Z', live, path).map(i => i.seg)
  expect(segs('v/20261201-0300-abc/segments.pmtiles')).toEqual(['c'])
  expect(segs(`v/${live}/segments.pmtiles`)).toEqual(['a', 'c'])
})
it('skips a drifted decision changed after the build', () => {
  const late = {...d1, changed: 4_000_000_000}
  expect(segmentTodo(data, [late], [], '2026-12-19T02:00:00Z', 'v1').map(i => i.seg)).toEqual(['a', 'c'])
})
it('orders reported, drift, low, then by id', () => {
  const items = segmentTodo(data, [d1], [{kind: 'segment', target: 'c'} as ReportedItem], '2026-12-19T02:00:00Z', 'v1')
  expect(items.map(i => [i.seg, i.reason])).toEqual([['c', 'reported'], ['b', 'drift'], ['a', 'low']])
})

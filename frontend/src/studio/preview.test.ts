import {expect, it} from 'vitest'
import type {DescentStats} from '../map/descents'
import type {ResortData, TrackRow} from './api'
import {boundsOf, hiddenDescentsFor, isPending, previewLines, previewRows, todoGroups} from './preview'

const built = '2026-12-19T02:00:00Z', after = Date.parse(built) / 1000 + 60
const day = {id: 'day-u1', source: 'day', state: 'bin', changed: after, edits: null} as unknown as TrackRow
const arch = {id: 'Mátra 5', source: 'archive', state: 'map', changed: after, edits: {keep: [1, 2], cuts: []}} as unknown as TrackRow
const old = {id: 'Old', source: 'archive', state: 'bin', changed: 1, edits: null} as unknown as TrackRow
const stats = [{id: 1, file: 'day-u1-0.gpx'}, {id: 2, file: 'day-u1-1-1.gpx'}, {id: 3, file: 'Mátra 5.gpx'},
  {id: 4, file: 'Old.gpx'}, {id: 5, file: 'day-u10-0.gpx'}] as DescentStats[]
it('hides pending changes from the published tracks only', () =>
  expect(hiddenDescentsFor([day, arch, old], stats, built)).toEqual([1, 2, 3]))
it('draws the edited line of a track on the map', () => {
  const fc = previewLines([{row: arch, pieces: [[[47, 12, 0, 0], [47.1, 12, 0, 1], [47.2, 12, 0, 2], [47.3, 12, 0, 3]]]},
                           {row: day, pieces: [[[1, 1, 0, 0], [2, 2, 0, 1]]]}])
  expect(fc.features).toHaveLength(1)
  expect(fc.features[0].geometry.coordinates).toEqual([[12, 47.1], [12, 47.2]])
  expect(fc.features[0].properties).toEqual({id: 'Mátra 5'})
})
it('knows a change newer than the build', () => {
  expect(isPending(day, built)).toBe(true); expect(isPending(old, built)).toBe(false)
  expect(isPending({...old, changed: null}, built)).toBe(false)
})
it('previews only edited or brand-new map rows, newest first, at most the cap', () => {
  const fresh = {id: 'day-u2', source: 'day', state: 'map', changed: after + 5, edits: null} as unknown as TrackRow
  const accepted = {id: 'Old2', source: 'archive', state: 'map', changed: after + 9, edits: null} as unknown as TrackRow
  const s = [...stats, {id: 9, file: 'Old2.gpx'}] as DescentStats[]
  expect(previewRows([day, arch, fresh, accepted], s, built).map(r => r.id)).toEqual(['day-u2', 'Mátra 5'])
  expect(previewRows([day, arch, fresh], s, built, 1).map(r => r.id)).toEqual(['day-u2'])
})
it('with unknown stats previews only edited rows', () => {
  const fresh = {id: 'day-u2', source: 'day', state: 'map', changed: after + 5, edits: null} as unknown as TrackRow
  expect(previewRows([arch, fresh], null, built).map(r => r.id)).toEqual(['Mátra 5'])
})
it('keeps the published line of an edited row that is not previewed, and hides a binned one anyway', () => {
  const rows = [arch, day]
  expect(hiddenDescentsFor(rows, stats, built, new Set())).toEqual([1, 2])
  expect(hiddenDescentsFor(rows, stats, built, new Set(['Mátra 5']))).toEqual([1, 2, 3])
})
it('bounds rows and shapes, or nothing', () => {
  expect(boundsOf([], [])).toBeNull()
  expect(boundsOf([{bbox: null} as unknown as TrackRow], [])).toBeNull()
  const poly = {type: 'Polygon' as const, coordinates: [[[10, 40], [12, 40], [12, 41], [10, 40]]]}
  expect(boundsOf([{bbox: [11, 39, 13, 40.5]} as unknown as TrackRow], [poly])).toEqual([10, 39, 13, 41])
})
it('sorts the to-do into four groups', () => {
  const rows = [{id: 'a', state: 'map', checked: false}, {id: 'b', state: 'map', checked: true},
    {id: 'c', state: 'unsorted', checked: false}, {id: 'd', state: 'bin', checked: false}] as unknown as TrackRow[]
  const data = {tracks: rows, reports: [{kind: 'track', target: 'a'}]} as ResortData
  const seg = [{seg: 's1', decision: null, reason: 'low' as const, resort: 'R'}, {seg: 's2', decision: null, reason: 'low' as const, resort: 'Q'}]
  const g = todoGroups(data, seg, 'R')
  expect(g.new.map(r => r.id)).toEqual(['a']); expect(g.unsorted.map(r => r.id)).toEqual(['c'])
  expect(g.reports).toHaveLength(1); expect(g.segments.map(s => s.seg)).toEqual(['s1'])
})

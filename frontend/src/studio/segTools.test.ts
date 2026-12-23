import {expect, it} from 'vitest'
import type {Polygon} from 'geojson'
import type {DecisionRow} from './api'
import type {StudioData, StudioSegment} from './data'
import {decideBody, formChange, hiddenSections, mapShapes, segState} from './segTools'

const SQ: Polygon = {type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]]}
const SQ2: Polygon = {type: 'Polygon', coordinates: [[[5, 5], [5, 6], [6, 6], [5, 5]]]}
const entry: StudioSegment = {shape: SQ, resort: 'R', low: true, hidden: false}

it('builds a new decision from the section', () =>
  expect(decideBody('k-1', entry, 'v1', null, {accept: true})).toEqual(
    {shape: SQ, resort: 'R', seg: 'k-1', version: 'v1', accept: true, hide: false, run: null, signed: null, grade: null}))
it('updates the current decision and hiding clears accept', () => {
  const cur = {id: 'd-1', accept: true, hide: false, run: 'A', signed: 0, grade: null} as DecisionRow
  expect(decideBody('k-1', entry, 'v1', cur, {hide: true})).toMatchObject({id: 'd-1', accept: false, hide: true, run: 'A', signed: 0})
})
it('accepting a hidden section shows it again', () => {
  const cur = {id: 'd-1', accept: false, hide: true, run: null, signed: null, grade: null} as DecisionRow
  expect(decideBody('k-1', entry, 'v1', cur, {accept: true})).toMatchObject({accept: true, hide: false})
})
it.each([[null, 'none'], [{hide: true, grade: 1}, 'hidden'], [{grade: 1}, 'edited'], [{run: 'A'}, 'edited'],
  [{accept: true}, 'accepted'], [{accept: false, hide: false, run: null, signed: null, grade: null}, 'none']] as const)(
  'state of %j', (d, s) => expect(segState(d as DecisionRow | null)).toBe(s))

it('draws sections hidden on the build or by a decision on it, and edited ones', () => {
  const data = {segments: {a: {...entry, hidden: true}, b: entry}, decisions: {}, exported: null} as StudioData
  const d = (p: Partial<DecisionRow>) => ({active: true, version: 'v1', shape: SQ2, accept: false, hide: false, run: null, signed: null, grade: null, ...p}) as DecisionRow
  expect(mapShapes(data, [d({hide: true}), d({grade: 2}), d({hide: true, active: false}), d({hide: true, version: 'v0'}), d({accept: true})], 'v1'))
    .toEqual({hidden: [SQ, SQ2], edited: [SQ2]})
})

it('turns the form into a decision change: no run name means no colour', () => {
  expect(formChange(' Piros 1 ', '1', '')).toEqual({run: 'Piros 1', signed: 1, grade: null})
  expect(formChange('  ', '2', '0')).toEqual({run: null, signed: null, grade: 0})
  expect(formChange('A', '', '2')).toEqual({run: 'A', signed: null, grade: 2})
})

import {statsFor} from './segTools'
it('prefers the published stats, then the entry stats', () => {
  const pub = {avg: 1} as never, own = {avg: 2} as never
  expect(statsFor({'k-1': pub}, 'k-1', {...entry, stats: own})).toBe(pub)
  expect(statsFor({}, 'k-1', {...entry, stats: own})).toBe(own)
  expect(statsFor(null, 'k-1', entry)).toBeNull()
})

it('stops drawing a build-hidden section once its decision is not a hide', () => {
  const data = {segments: {a: {...entry, hidden: true, shape: SQ}}, decisions: {}, exported: null} as StudioData
  const d = (p: Partial<DecisionRow>) => ({id: 'd1', seg: 'a', active: true, version: 'v1', shape: SQ, accept: false, hide: false, run: null, signed: null, grade: null, ...p}) as DecisionRow
  expect(mapShapes(data, [d({accept: true})], 'v1').hidden).toEqual([])
  expect(mapShapes(data, [d({active: false})], 'v1').hidden).toEqual([])
  expect(mapShapes(data, [d({hide: true})], 'v1').hidden).toContain(SQ)
  expect(mapShapes(data, [], 'v1').hidden).toEqual([SQ])
})

it('lists the sections hidden on this map version since the build', () => {
  const d = (p: Partial<DecisionRow>) => ({seg: 'a', active: true, version: 'v1', hide: true, ...p}) as DecisionRow
  expect(hiddenSections([d({}), d({seg: 'b', version: 'v0'}), d({seg: 'c', active: false}), d({seg: 'e', hide: false}),
    d({seg: null})], 'v1')).toEqual(['a'])
})

it('keeps a hide made while a build ran when the sections kept their address', () => {
  const d = (p: Partial<DecisionRow>) => ({seg: 'a', active: true, version: 'v1', hide: true, ...p}) as DecisionRow
  const rows = [d({}), d({seg: 'b', version: 'v2'}), d({seg: 'c', version: 'v0'})]
  expect(hiddenSections(rows, 'v2', 'v/v1/segments.pmtiles')).toEqual(['a', 'b'])
  expect(hiddenSections(rows, 'v2', 'v/v2/segments.pmtiles')).toEqual(['b'])
  expect(hiddenSections(rows, 'v2', 'segments.pmtiles')).toEqual(['b'])
})

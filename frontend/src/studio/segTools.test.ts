import {expect, it} from 'vitest'
import type {Polygon} from 'geojson'
import type {DecisionRow} from './api'
import type {StudioData, StudioSegment} from './data'
import {decisionFor} from './segTodo'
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

const [v0, v1, v2, v3, v4] = ['01', '02', '03', '04', '05'].map(d => `202612${d}-0300-abc`)
const cut = `v/${v1}/segments.pmtiles`
const row = (p: Partial<DecisionRow>) => ({id: 'd-1', seg: 'a', active: true, version: v2, shape: SQ2, accept: false,
  hide: true, run: null, signed: null, grade: null, changed: 1, ...p}) as DecisionRow
const oneSection = {segments: {a: entry}, decisions: {}, exported: null} as StudioData

it('keeps a hide as long as the sections are the same', () => {
  const rows = [row({seg: 'z', version: v0}), row({}), row({seg: 'b', version: v3}), row({seg: 'y', version: v4})]
  expect(hiddenSections(rows, v3, cut)).toEqual(['a', 'b'])
  expect(hiddenSections(rows, v3, `v/${v3}/segments.pmtiles`)).toEqual(['b'])
  expect(hiddenSections(rows, v3, 'segments.pmtiles')).toEqual(['b'])
})

it('hatches such a section, reads it as hidden and can show it again', () => {
  const hide = row({})
  expect(mapShapes(oneSection, [hide], v3, cut).hidden).toEqual([SQ2])
  expect(mapShapes(oneSection, [row({version: v0}), row({version: v4})], v3, cut).hidden).toEqual([])
  const current = decisionFor('a', oneSection, [hide], v3, cut)
  expect(segState(current)).toBe('hidden')
  // the server finds a decision by its id, so showing again changes that one
  expect(decideBody('a', entry, v3, current, {hide: false})).toMatchObject({id: 'd-1', hide: false})
})

it('takes the hide, then the latest, of several decisions on the same sections', () => {
  const later = row({id: 'd-2', version: v3, hide: false, accept: true, changed: 2})
  expect(decisionFor('a', oneSection, [later, row({})], v3, cut)?.id).toBe('d-1')
  expect(decisionFor('a', oneSection, [row({hide: false, grade: 1}), later], v3, cut)?.id).toBe('d-2')
})

import {STRINGS} from '../i18n'
import {sectionName, sectionParts} from './segTools'
it('names a section by its run, with a number only when the run has several', () => {
  const hu = (k: keyof typeof STRINGS.hu) => STRINGS.hu[k]
  expect(sectionName('10', 3, hu)).toBe('10. pálya, 3. szakasz'); expect(sectionName('10a', undefined, hu)).toBe('10a pálya')
  expect(sectionName('Panorama', 2, hu)).toBe('Panorama, 2. szakasz'); expect(sectionName(null, undefined, hu)).toBe('Névtelen szakasz')
  const seg = (run: string | null, resort = 'R') => ({resort, stats: {run}})
  const data = {segments: {'k-10': seg('1'), 'k-2': seg('1'), 'k-3': seg('2'), 'k-4': seg('2', 'Q'), 'k-5': seg(null)}} as never
  expect([...sectionParts(data, null, 'R')]).toEqual([['k-2', 1], ['k-10', 2]])
  expect([...sectionParts(data, {'k-3': {run: '1'}} as never, 'R')]).toEqual([['k-2', 1], ['k-3', 2], ['k-10', 3]])
})

import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {Edits, TrackRow} from './api'
import {cutUndoable, itemKey, jumpCutBody, TodoListView} from './ResortView'
import type {TodoGroups} from './preview'

const row = (id: string, p: Partial<TrackRow> = {}) => ({id, source: 'day', state: 'map', added: '2026-12-01', label: null, ...p}) as unknown as TrackRow
const row1 = row('day-1'), row2 = row('day-2', {state: 'unsorted'}), row3 = row('day-3', {state: 'unsorted'})
const emptyGroups: TodoGroups = {new: [], reports: [], unsorted: [], segments: []}
const render = (p: {groups: TodoGroups; pending: number; selected?: string | null}) => renderToStaticMarkup(
  <LangProvider><TodoListView groups={p.groups} selected={p.selected ?? null} pending={p.pending} onSelect={() => {}}/></LangProvider>)

it('groups the to-do in four kinds with counts and the pending line', () => {
  const h = render({groups: {new: [row1], reports: [], unsorted: [row2, row3], segments: []}, pending: 1})
  expect(h.indexOf('New ski days')).toBeLessThan(h.indexOf('Unsorted'))
  expect(h.indexOf('Unsorted')).toBeLessThan(h.indexOf('Slope sections to review'))
  expect(h).toContain('Your changes are on the map after tonight')
  expect(h).toContain('Nothing waiting here')
  expect(render({groups: emptyGroups, pending: 0})).not.toContain('tonight')
})
it('marks the selected item', () => {
  const g = {...emptyGroups, new: [row1]}
  expect(render({groups: g, pending: 0, selected: itemKey({kind: 'track', row: row1})})).toContain('aria-current="true"')
  expect(render({groups: g, pending: 0})).not.toContain('aria-current')
})
it('names a slope section by its reason', () => {
  const g = {...emptyGroups, segments: [{seg: 's', decision: null, reason: 'drift' as const, resort: 'R'}]}
  expect(render({groups: g, pending: 0})).toContain('Changed since it was checked')
})

import {reportOpens} from './ResortView'
import type {StudioReport} from './api'
const rep = (p: Partial<StudioReport>) => ({kind: 'descent', target: 'day-1-2', track: 'day-1', reasons: {}, hidden: false, official: false, ...p}) as StudioReport
it('opens the track panel for a recorded-run report, as for a ski-day report', () => {
  expect(reportOpens(rep({}))).toEqual({track: 'day-1'})
  expect(reportOpens(rep({kind: 'track', target: 'day-1', track: 'day-1'}))).toEqual({track: 'day-1'})
  expect(reportOpens(rep({kind: 'track', track: undefined as never, target: 'Mátra 5'}))).toEqual({track: 'Mátra 5'})
  expect(reportOpens(rep({kind: 'segment', target: 's-1', track: undefined as never}))).toEqual({seg: 's-1'})
  expect(reportOpens(rep({track: undefined as never}))).toBeNull()
})
const renderWith = (reports: StudioReport[], tracks: TrackRow[]) => renderToStaticMarkup(
  <LangProvider><TodoListView groups={{...emptyGroups, reports}} tracks={tracks} selected={null} pending={0} onSelect={() => {}}/></LangProvider>)
it('labels a report by its track row, or generically, never by the raw id', () => {
  const day = row('day-AbCdEfGhIjKlMnOpQrStUv', {added: '2026-12-01'})
  const known = renderWith([rep({track: day.id}), rep({kind: 'track', target: day.id, track: day.id})], [day])
  expect(known).toContain('Ski day, added'); expect(known).not.toContain('day-AbCdEf')
  const unknown = renderWith([rep({track: 'day-ZzZzZzZzZzZzZzZzZzZzZz'}), rep({kind: 'track', target: 'day-QqQqQqQqQqQqQqQqQqQqQq', track: 'day-QqQqQqQqQqQqQqQqQqQqQq'})], [])
  expect(unknown).toContain('Recorded run'); expect(unknown).toContain('Ski day'); expect(unknown).not.toContain('day-ZzZz'); expect(unknown).not.toContain('day-QqQq')
  expect(renderWith([rep({kind: 'segment', target: 'seg-1', track: undefined as never})], [])).toContain('seg-1')
})

import {SectionsList} from './ResortView'
const sections = (items: {seg: string | null; decision: string | null; reason: 'reported' | 'drift' | 'low'; resort: string}[]) =>
  renderToStaticMarkup(<LangProvider><SectionsList items={items} onOpen={() => {}}/></LangProvider>)
it('offers the slope sections waiting for review as a collapsed group with their count', () => {
  const h = sections([{seg: 's-1', decision: null, reason: 'drift', resort: 'R'}, {seg: 's-2', decision: null, reason: 'reported', resort: 'R'}])
  expect(h).toContain('Slope sections to review'); expect(h).toContain('>2<'); expect(h).toContain('aria-expanded="false"')
  expect(h).not.toContain('s-1')
})
it('shows nothing when no section is waiting', () => {
  expect(sections([])).toBe('')
})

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
it('calls a ski day and the reports on it by the skier', () => {
  const anna = {id: '4f2a1c', name: 'Anna'}
  expect(renderWith([rep({track: 'day-1'})], [row('day-1', {person: anna})])).toContain('Anna, added 1 December 2026')
  const gone = renderWith([rep({person: anna}), rep({kind: 'track', target: 'day-1', person: {id: '4f2a1c', name: null}})], [])
  expect(gone).toContain('>Anna<'); expect(gone).toContain('>Skier 4f2a1c<')
})

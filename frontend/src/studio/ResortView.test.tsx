import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {TrackRow} from './api'
import {itemKey, TodoListView} from './ResortView'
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
  expect(h).toContain('Your changes go live after tonight')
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

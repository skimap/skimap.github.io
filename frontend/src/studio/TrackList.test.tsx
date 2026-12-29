// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {TrackList, type TrackListProps} from './TrackList'
import type {Row} from './listModel'

const mk = (i: number, o: Partial<Row> = {}): Row => ({
  id: `f${i}`, source: 'archive', label: `dir/file-${i}.gpx`, resort: 'R', skier: null,
  date: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, state: 'map', checked: false, edits: null, points: 5, parts: 1,
  hidden: false, added: null, changed: null, bbox: null, ...o,
})
const calls = {onFilter: vi.fn(), onQuery: vi.fn(), onSelect: vi.fn(), onApproveAll: vi.fn(), onBack: vi.fn()}
const show = (rows: Row[], p: Partial<TrackListProps> = {}) => render(
  <LangProvider><TrackList rows={rows} filter="todo" query="" selected={new Set()} current={null} wide busy={false} {...calls} {...p}/></LangProvider>)
const names = () => screen.getAllByRole('option').map(o => /file-\d+/.exec(o.textContent ?? '')?.[0])
const option = (i: number) => screen.getByRole('option', {name: new RegExp(`file-${i}\\.gpx`)})
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('has three chips with their counts and marks the active one', () => {
  show([mk(1), mk(2, {warnings: ['jump']}), mk(3, {checked: true})])
  expect(within(screen.getByRole('group', {name: 'Filters'})).getAllByRole('button').map(b => b.textContent)).toEqual(['To do 2', 'Done 1', 'All 3'])
  expect(screen.getByRole('button', {pressed: true}).textContent).toBe('To do 2')
  fireEvent.click(screen.getByRole('button', {name: 'Done 1'})); expect(calls.onFilter).toHaveBeenCalledWith('done')
})
it('puts what needs a look first and approves the rest with one press, only what the list shows', () => {
  const rows = [mk(1), mk(2, {warnings: ['jump']}), mk(3), mk(4, {checked: true})]
  show(rows, {keep: new Set(['f4'])})
  expect(names()).toEqual(['file-2', 'file-4', 'file-3', 'file-1'])
  expect(screen.getAllByRole('heading').map(h => h.textContent)).toEqual(['Take a look 1', 'Nothing wrong 3'])
  fireEvent.click(screen.getByRole('button', {name: 'Approve all'})); expect(calls.onApproveAll).toHaveBeenLastCalledWith(['f3', 'f1']); cleanup()
  show(rows, {query: 'file-1'})
  fireEvent.click(screen.getByRole('button', {name: 'Approve all'})); expect(calls.onApproveAll).toHaveBeenLastCalledWith(['f1']); cleanup()
  show([rows[1]]); expect(screen.queryByRole('button', {name: 'Approve all'})).toBeNull()
})
it('a row says when, how long and why it waits; a done one says nothing about old warnings', () => {
  show([mk(1, {warnings: ['fast', 'jump'], reported: true, km: 12.34, state: 'unsorted'}), mk(2, {edits: {keep: [1, 3], cuts: []}})])
  expect(option(1).textContent).toContain('12.3\u00a0km · Not on the map')
  expect(option(1).textContent).toContain('Reported, Jump, Too fast')
  expect(option(2).textContent).toContain('Trimmed, not approved yet'); cleanup()
  show([mk(1, {warnings: ['fast'], checked: true, official: true, km: 3})], {filter: 'done'})
  expect(option(1).textContent).not.toContain('Too fast'); expect(within(option(1)).getByRole('img', {name: 'Official'})).toBeTruthy()
  expect(screen.getByRole('heading').textContent).toBe('2 January 2026 1')
})
it('a click opens a file; its box ticks it without the open one, and ctrl-click adds it to the open one', () => {
  show([mk(1), mk(2)], {current: 'f1'})
  expect(option(1).getAttribute('aria-current')).toBe('true'); expect(option(1).getAttribute('aria-selected')).toBe('false')
  fireEvent.click(option(2)); expect(calls.onSelect).toHaveBeenLastCalledWith(new Set(['f2']), 'f2', false)
  fireEvent.click(within(option(2)).getByRole('checkbox')); expect(calls.onSelect).toHaveBeenLastCalledWith(new Set(['f2']), 'f2', true)
  expect(calls.onSelect).toHaveBeenCalledTimes(2)
  fireEvent.click(option(2), {ctrlKey: true}); expect(calls.onSelect).toHaveBeenLastCalledWith(new Set(['f1', 'f2']), 'f2', true)
})
it('Ctrl+A ticks every file of the list, but not while a search is typed', () => {
  show([mk(1), mk(2), mk(3, {checked: true})])
  fireEvent.keyDown(screen.getByRole('searchbox'), {key: 'a', ctrlKey: true}); expect(calls.onSelect).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole('listbox'), {key: 'a', ctrlKey: true}); expect(calls.onSelect).toHaveBeenLastCalledWith(new Set(['f1', 'f2']), null, true)
})
it('draws only what is on screen of a long list', () => {
  show(Array.from({length: 1000}, (_, i) => mk(i)))
  const n = screen.getAllByRole('option').length
  expect(n).toBeGreaterThan(10); expect(n).toBeLessThanOrEqual(30)
})
it('says when everything is done and leads back; a search without a hit says there is no file', () => {
  show([mk(1, {checked: true})])
  expect(screen.getByRole('status').textContent).toContain('Done, nothing more to do here.')
  fireEvent.click(screen.getByRole('button', {name: 'Back to the to-do list'})); expect(calls.onBack).toHaveBeenCalled(); cleanup()
  show([mk(1)], {query: 'zzz'}); expect(screen.getByText('No files here')).toBeTruthy(); expect(screen.queryByRole('button', {name: 'Back to the to-do list'})).toBeNull()
})

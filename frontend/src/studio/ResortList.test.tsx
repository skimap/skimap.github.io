// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import type {EuArea, Town} from '../map/euAreas'
import {findRows, placesOf, ResortListView, resortRows, splitRows, waitingIn, type ResortRow} from './ResortList'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const row = (resort: string | null, o: Partial<ResortRow> = {}): ResortRow => ({resort, new: 0, reports: 0, unsorted: 0, segments: 0, ...o})
function list(p: Partial<Parameters<typeof ResortListView>[0]> & {rows: ResortRow[]}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const f = {onOpen: vi.fn(), onStart: vi.fn(), onQuery: vi.fn()}
  render(<LangProvider><ResortListView query="" {...f} {...p}/></LangProvider>)
  return f
}
const texts = () => screen.queryAllByRole('listitem').map(li => li.textContent)

it('sorts by what is waiting and puts Unknown last', () => {
  const rows = resortRows([{resort: 'B', new: 1, reports: 0, unsorted: 0}, {resort: null, new: 9, reports: 0, unsorted: 0},
    {resort: 'A', new: 0, reports: 0, unsorted: 3}], [{resort: 'A', reason: 'low'}])
  expect(rows.map(r => r.resort)).toEqual(['A', 'B', null])
})
it('includes resorts that only have slope sections; a reported one is something to do, an uncertain one is not', () => {
  const rows = resortRows([], [{resort: 'Z', reason: 'low'}, {resort: 'Z', reason: 'drift'}, {resort: 'Y', reason: 'reported'}])
  expect(rows).toEqual([row('Y', {reports: 1, segments: 1}), row('Z', {segments: 2})])
  expect(rows.map(waitingIn)).toEqual([1, 0])
})
it('parts the resorts with something to do from the rest, which are in the order of their names', () => {
  const s = splitRows([row('B', {new: 2}), row('Z', {segments: 9}), row('Á', {segments: 1}), row(null, {unsorted: 1})])
  expect(s.waiting.map(r => r.resort)).toEqual(['B', null]); expect(s.rest.map(r => r.resort)).toEqual(['Á', 'Z'])
})

it('says how much waits and where, and starts with the first resort', () => {
  const f = list({rows: [row('Kreischberg', {new: 7, reports: 1, segments: 98}), row('Hochkönig', {new: 2, unsorted: 1})]})
  expect(screen.getByRole('heading', {level: 1}).textContent).toBe('11 things to do in 2 places')
  fireEvent.click(screen.getByRole('button', {name: 'Start: Kreischberg'}))
  expect(f.onStart).toHaveBeenCalledWith('Kreischberg'); expect(f.onOpen).not.toHaveBeenCalled()
  expect(texts()).toEqual(['Kreischberg7 new · 1 reported8', 'Hochkönig2 new · 1 not on the map3'])
  fireEvent.click(screen.getByRole('button', {name: /^Hochkönig/})); expect(f.onOpen).toHaveBeenCalledWith('Hochkönig')
})
it('says one thing, or one place, in words that fit', () => {
  list({rows: [row('A', {new: 1})]}); expect(screen.getByRole('heading', {level: 1}).textContent).toBe('1 thing to do'); cleanup()
  list({rows: [row('A', {new: 3})]}); expect(screen.getByRole('heading', {level: 1}).textContent).toBe('3 things to do')
})
it('names the unknown resort and says what its files lack', () => {
  const f = list({rows: [row(null, {new: 1, unsorted: 2})]})
  expect(texts()).toEqual(['Unknown resort3 without a resort3'])
  fireEvent.click(screen.getByRole('button', {name: /^Start/})); expect(f.onStart).toHaveBeenCalledWith(null)
})
it('folds the resorts with nothing new away until they are asked for', () => {
  list({rows: [row('A', {new: 1}), row('B', {segments: 4}), row('C')]})
  expect(texts()).toHaveLength(1)
  const fold = screen.getByRole('button', {name: 'No new files (2)'})
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(fold); expect(texts()).toEqual(['A1 new1', 'BSlope sections: 4', 'C'])
  fireEvent.click(fold); expect(texts()).toHaveLength(1)
})
it('with nothing left to do it says so and shows every resort', () => {
  list({rows: [row('B', {segments: 4})]})
  expect(screen.getByRole('heading', {level: 1}).textContent).toBe('Nothing left to do')
  expect(screen.queryByRole('button', {name: /^Start/})).toBeNull(); expect(texts()).toHaveLength(1)
})
it('a search looks into the folded ones too, without accents, and says when it finds none', () => {
  list({rows: [row('A', {new: 1}), row('Sölden', {segments: 4})], query: 'sold'}); expect(texts()).toEqual(['SöldenSlope sections: 4']); cleanup()
  list({rows: [row('A', {new: 1})], query: 'zzz'}); expect(texts()).toEqual([]); expect(screen.getByText('No resort found')).toBeTruthy()
})
it('Enter in the search opens the first resort it found', () => {
  const f = list({rows: [row('A', {new: 1}), row('Sölden', {segments: 4})], query: 'sold'})
  fireEvent.keyDown(screen.getByRole('searchbox'), {key: 'Enter'}); expect(f.onOpen).toHaveBeenCalledWith('Sölden')
})

const TOWNS = new Map<string, Town[]>([['Kreischberg', [{km: 6.5, names: ['Murau']}]], ['Grebenzen', [{km: 3, names: ['Murau']}]]])
it('finds a resort by a town near it, after those of that name and the nearest first', () => {
  const rows = [row('Kreischberg', {new: 5}), row('Skilift Murau'), row(null, {new: 9}), row('Grebenzen'), row('Hochkar')]
  expect(findRows(rows, TOWNS, 'MURAU').map(r => [r.resort, r.town])).toEqual([['Skilift Murau', undefined], ['Grebenzen', 'Murau'], ['Kreischberg', 'Murau']])
  expect(findRows(rows, TOWNS, ' ')).toEqual(rows)
})
it('shows the town that found it, and none when its name did', () => {
  list({rows: [row('Kreischberg')], towns: TOWNS, query: 'mur'}); expect(texts()[0]).toContain('Murau'); cleanup()
  list({rows: [row('Kreischberg')], towns: TOWNS, query: 'kreisch'}); expect(texts()[0]).not.toContain('Murau')
})
it('a resort is on the map where the server has it, else where the area of its name is', () => {
  const areas = [{name: 'B', lat: 3, lon: 4}, {name: 'A', lat: 9, lon: 9}] as EuArea[]
  expect([...placesOf(['A', 'B', 'C'], [['A', 1, 2]], areas)]).toEqual([['A', [2, 1]], ['B', [4, 3]]])
})

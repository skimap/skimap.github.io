import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {Town} from '../map/euAreas'
import {findRows, ResortListView, resortRows, type ResortRow} from './ResortList'

const render = (p: {rows: ResortRow[]; query: string; towns?: Map<string, Town[]>}) =>
  renderToStaticMarkup(<LangProvider><ResortListView {...p} onQuery={() => {}} onOpen={() => {}}/></LangProvider>)

it('sorts by what is waiting and puts Unknown last', () => {
  const rows = resortRows([{resort: 'B', new: 1, reports: 0, unsorted: 0}, {resort: null, new: 9, reports: 0, unsorted: 0},
    {resort: 'A', new: 0, reports: 0, unsorted: 3}], new Map([['A', 1]]))
  expect(rows.map(r => r.resort)).toEqual(['A', 'B', null])
})
it('includes resorts that only have slope sections', () => {
  const rows = resortRows([], new Map([['Z', 2]]))
  expect(rows).toEqual([{resort: 'Z', new: 0, reports: 0, unsorted: 0, segments: 2}])
})
it('filters without accents and shows the counts', () => {
  const h = render({rows: [{resort: 'Sölden', new: 2, reports: 1, unsorted: 0, segments: 4}], query: 'sold'})
  expect(h).toContain('Sölden'); expect(h).toContain('Slope sections to review'); expect(h).toContain('>4<')
  expect(render({rows: [], query: 'x'})).toContain('Nothing waiting here')
  expect(render({rows: [{resort: 'Sölden', new: 2, reports: 1, unsorted: 0, segments: 4}], query: 'zzz'})).toContain('Nothing waiting here')
})
it('names the unknown resort', () => {
  expect(render({rows: [{resort: null, new: 1, reports: 0, unsorted: 0, segments: 0}], query: ''})).toContain('Unknown resort')
})

const row = (resort: string | null, n = 0): ResortRow => ({resort, new: n, reports: 0, unsorted: 0, segments: 0})
const TOWNS = new Map([['Kreischberg', [{km: 6.5, names: ['Murau']}]], ['Grebenzen', [{km: 3, names: ['Murau']}]]])
it('finds a resort by a town near it, after those of that name and the nearest first', () => {
  const rows = [row('Kreischberg', 5), row('Skilift Murau'), row(null, 9), row('Grebenzen'), row('Hochkar')]
  expect(findRows(rows, TOWNS, 'MURAU').map(r => [r.resort, r.town])).toEqual([['Skilift Murau', undefined], ['Grebenzen', 'Murau'], ['Kreischberg', 'Murau']])
  expect(findRows(rows, TOWNS, ' ')).toEqual(rows)
})
it('shows the town that found it, and none when its name did', () => {
  expect(render({rows: [row('Kreischberg')], towns: TOWNS, query: 'mur'})).toContain('>Murau<')
  expect(render({rows: [row('Kreischberg')], towns: TOWNS, query: 'kreisch'})).not.toContain('Murau')
})

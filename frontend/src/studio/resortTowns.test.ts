import {afterEach, expect, it, vi} from 'vitest'
import type {EuArea} from '../map/euAreas'
import type {Manifest} from '../map/manifest'
import {_forgetResortCentres} from '../day/resortCentres'
import {byTown, loadTownSources, resortTowns} from './resortTowns'

afterEach(() => { vi.unstubAllGlobals(); _forgetResortCentres() })

const area = (id: string, name: string, lat: number, lon: number, ...towns: [number, string][]): EuArea =>
  ({id, name, lat, lon, country: 'AT', ...(towns.length ? {towns: towns.map(([km, n]) => ({km, names: [n]}))} : {})})
const names = (m: Map<string, {names: string[]}[]>, resort: string) => m.get(resort)?.map(t => t.names[0])

it('takes the towns of the European area at the place of the resort, whatever it is called there', () => {
  const areas = [area('a', 'Planai & Hochwurzen', 47.37, 13.7, [2, 'Schladming']), area('b', 'Kreischberg', 47.08, 14.07, [6.5, 'Murau'])]
  const m = resortTowns(['Planai', 'Hochwurzen', 'Kreischberg', 'Far'], [['Planai', 47.38, 13.72], ['Hochwurzen', 47.36, 13.66], ['Kreischberg', 47.08, 14.07], ['Far', 40, 0]], areas)
  expect(names(m, 'Planai')).toEqual(['Schladming']) // one area can stand for two resorts
  expect(names(m, 'Hochwurzen')).toEqual(['Schladming'])
  expect(names(m, 'Kreischberg')).toEqual(['Murau'])
  expect(m.has('Far')).toBe(false)
})
it('prefers the area of the same name to a nearer one', () => {
  const areas = [area('near', 'Other', 47.001, 12, [1, 'Wrong']), area('same', 'Alpe', 47.05, 12, [1, 'Right'])]
  expect(names(resortTowns(['Alpe'], [['Alpe', 47, 12]], areas), 'Alpe')).toEqual(['Right'])
})
it('joins the towns of two resorts with one name, and knows a typed name by the name alone', () => {
  const areas = [area('1', 'Pleso', 49, 20, [3, 'Štrba']), area('2', 'Pleso', 45, 15, [1, 'Zagreb'])]
  expect(names(resortTowns(['Pleso'], [['Pleso', 49, 20], ['Pleso', 45, 15]], areas), 'Pleso')).toEqual(['Zagreb', 'Štrba'])
  expect(names(resortTowns(['Pleso'], [], areas), 'Pleso')).toEqual(['Zagreb', 'Štrba'])
})
it('finds by town only what its own name does not', () => {
  const towns = new Map([['Kreischberg', [{km: 6.5, names: ['Murau']}]], ['Murau Lift', [{km: 1, names: ['Murau']}]]])
  expect(byTown(['Kreischberg', 'Murau Lift', 'Hochkar'], towns, 'murau')).toEqual([{resort: 'Kreischberg', town: 'Murau'}])
  expect(byTown(['Kreischberg'], towns, ' ')).toEqual([])
})
it('fetches the site’s list one folder up, and gives up quietly', async () => {
  const urls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { urls.push(url); return new Response(JSON.stringify(url.includes('day-resorts') ? [['Alpe', 47, 12]] : {areas: []})) }))
  const m = {areas: 'v/1/areas.json'} as Manifest
  expect(await loadTownSources(m)).toEqual({centres: [['Alpe', 47, 12]], areas: []})
  expect(urls).toContain('../day-resorts.json')
  expect(await loadTownSources({} as Manifest)).toBeNull()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', {status: 500})))
  expect(await loadTownSources({areas: 'v/2/areas.json'} as Manifest)).toBeNull()
})

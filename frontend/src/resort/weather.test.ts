import {describe, expect, it, vi} from 'vitest'
import type {EuArea} from '../map/euAreas'
import {addDays} from '../sun/clock'
import type {Forecast, Hour} from '../sun/forecast'
import type {SunDirectory, SunResortInfo} from '../sun/format'
import type {Resort} from './resorts'
import {rowPlace, skiDays, sunPlace, weatherPlace, zoneAt} from './weather'

const TODAY = '2026-12-27', TZ = 'Europe/Vienna'
/** From yesterday 0:00 on, -5 °C and clear; `over` changes the hours it names ("28T09"). */
const forecast = (over: Record<string, Partial<Hour>> = {}, days = 7): Forecast => ({fetchedAt: 0, hours: Array.from({length: days * 24}, (_, i) => {
    const t = `${addDays(TODAY, Math.floor(i / 24) - 1)}T${String(i % 24).padStart(2, '0')}:00`
    return {t, temp: -5, cloud: 0, snow: 0, rain: 0, ...over[t.slice(8, 13)]}
})})
const morning = new Date(`${TODAY}T07:00:00Z`), evening = new Date(`${TODAY}T20:00:00Z`)
const span = (day: number, from: number, to: number, hour: Partial<Hour>) =>
    Object.fromEntries(Array.from({length: to - from + 1}, (_, i) => [`${day}T${String(from + i).padStart(2, '0')}`, hour]))
const monday = (over: Record<string, Partial<Hour>>) => skiDays(forecast(over), evening, TZ)[0]

describe('skiDays', () => {
    it('are five from today, and from tomorrow once the lifts have closed', () => {
        const day = skiDays(forecast(), morning, TZ)
        expect(day.map(d => d.ymd)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'])
        expect(day.map(d => d.today)).toEqual([true, false, false, false, false])
        const next = skiDays(forecast(), evening, TZ)
        expect([next.length, next[0].ymd, next[4].ymd, next[0].today]).toEqual([5, '2026-12-28', '2027-01-01', false])
    })
    it('go by the clock of the resort', () => {
        const at = new Date(`${TODAY}T15:30:00Z`)
        expect(skiDays(forecast(), at, TZ)[0].ymd).toBe('2026-12-28')
        expect(skiDays(forecast(), at, 'Europe/London')[0].ymd).toBe(TODAY)
    })
    it('count the snow of the night to the morning after it', () => {
        const [mon, tue, wed] = skiDays(forecast({'28T16': {snow: 1}, '28T17': {snow: 2}, '29T03': {snow: 3}, '29T16': {snow: 4}, '29T17': {snow: 8}}), evening, TZ)
        expect([mon.snow, tue.snow, wed.snow]).toEqual([1, 9, 8])
    })
    it('take the temperature of noon', () => {
        expect(monday({'28T12': {temp: 1.4}}).temp).toBe(1.4)
    })
    it('name the sky after what the lifts\' hours bring', () => {
        expect(monday({}).sky).toBe('sun')
        expect(monday(span(28, 10, 16, {cloud: 50})).sky).toBe('part')
        expect(monday(span(28, 10, 16, {cloud: 90})).sky).toBe('cloud')
        expect(monday(span(28, 0, 8, {cloud: 100, snow: 2})).sky).toBe('sun') // it snowed in the night
        expect(monday(span(28, 10, 13, {cloud: 100, snow: 0.5})).sky).toBe('snow')
        expect(monday(span(28, 10, 13, {cloud: 100, rain: 0.5})).sky).toBe('rain')
        expect(monday(span(28, 10, 13, {cloud: 100, rain: 0.5, snow: 1})).sky).toBe('snow') // 2 mm of rain, 5.7 mm as snow
        expect(monday(span(28, 10, 16, {cloud: 100, rain: undefined})).sky).toBe('cloud') // a server that sends no rain yet
    })
    it('are fewer where the forecast ends sooner or has a hole', () => {
        expect(skiDays(forecast({}, 4), evening, TZ)).toHaveLength(2)
        expect(skiDays(forecast({'29T11': {snow: null}}), evening, TZ)).toHaveLength(1)
        expect(skiDays(forecast({'28T12': {temp: null}}), evening, TZ)).toEqual([])
        expect(skiDays(forecast(), new Date('2027-01-20T07:00:00Z'), TZ)).toEqual([])
    })
})

const resort = (over: Partial<Resort> = {}): Resort =>
    ({id: 'a1', slug: 'berg', name: 'Berg', country: 'AT', box: [12, 47, 12.2, 47.2], recordings: 3, marked: 1, runs: [], ...over})
const info = (name: string, lat: number, lon: number, elev: number) => ({name, lat, lon, elev, tz: 'Europe/Rome'}) as SunResortInfo
const sun = (...resorts: SunResortInfo[]): SunDirectory => ({resorts, blocksStart: 0})
const row = (over: Partial<EuArea> = {}): EuArea => ({id: 'a1', name: 'Berg', lat: 47.11, lon: 12.11, country: 'AT', elev: 1500, ...over})

describe('the point the weather is asked for', () => {
    it('is the sun view\'s for a recorded area, by its name or as the one in the same place', () => {
        const near = info('Skigebiet Berg', 47.103, 12.1, 1700), named = info('Berg', 47.15, 12.1, 1800)
        expect(sunPlace(resort(), sun(near, named))).toEqual({name: 'Berg', lat: 47.15, lon: 12.1, elev: 1800, tz: 'Europe/Rome'})
        expect(sunPlace(resort(), sun(near))).toMatchObject({name: 'Skigebiet Berg', elev: 1700})
        expect(sunPlace(resort(), sun(info('Tal', 47.15, 12.1, 900)))).toBeNull()
        expect(sunPlace(resort(), null)).toBeNull()
    })
    it('is else the area\'s own, on its country\'s clock and kept under its id', () => {
        expect(rowPlace(resort(), row(), null)).toEqual({name: 'area:a1', lat: 47.11, lon: 12.11, elev: 1500, tz: 'Europe/Vienna'})
        expect(rowPlace(resort({country: 'GB'}), row(), null)!.tz).toBe('Europe/London')
    })
    it('borrows the height of a sun area nearby where none is known', () => {
        expect(rowPlace(resort(), row({elev: undefined}), sun(info('Tal', 47.15, 12.1, 900)))).toMatchObject({lat: 47.11, elev: 900})
        expect(rowPlace(resort(), row({elev: undefined}), sun(info('Weit', 48, 12.1, 900)))).toBeNull()
        expect(rowPlace(resort(), undefined, null)).toBeNull()
    })
    it('is none for a lift pass, and nothing is loaded for it', async () => {
        const fetch = vi.fn()
        expect(await weatherPlace(resort({pass: true}), {sun: 'u://sun', areas: 'u://areas'}, {fetch, cache: undefined})).toBeNull()
        expect(fetch).not.toHaveBeenCalled()
    })
    it('needs only the list of areas for one that nobody recorded', async () => {
        const fetch = vi.fn(async () => ({ok: true, json: async () => ({areas: [row()]})}) as Response)
        expect(await weatherPlace(resort({estimated: true}), {sun: 'u://sun', areas: 'u://areas1'}, {fetch, cache: undefined})).toMatchObject({name: 'area:a1', elev: 1500})
        expect(fetch.mock.calls).toEqual([['u://areas1']])
    })
})

describe('zoneAt', () => {
    const area = (id: string, lat: number, lon: number, country: string | null): EuArea => ({id, name: id, lat, lon, country})
    it('is the clock of the nearest ski area', () => {
        const areas = [area('a', 47.2, 12.7, 'AT'), area('b', 45.4, 25.5, 'RO'), area('c', 42.7, 23.3, null)]
        expect([zoneAt([47.3, 12.8], areas), zoneAt([45.5, 25.6], areas), zoneAt([42.7, 23.3], areas), zoneAt([45.5, 25.6], [])])
            .toEqual(['Europe/Vienna', 'Europe/Athens', 'Europe/Vienna', 'Europe/Vienna'])
    })
})

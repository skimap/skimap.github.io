// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {localToDate} from '../sun/clock'
import {DIRS} from '../sun/light'
import {createSlotStore} from '../sun/slot'
import type {SunBlock} from '../sun/format'
import SunSheet from './SunSheet'
import type {SunModel} from './useSun'

vi.hoisted(() => vi.stubEnv('VITE_DAY_URL', 'https://day.example'))
const YMD = '2026-01-15', TZ = 'Europe/Budapest'
let lat = 47
/** A slope in the shade all day, at a new place for each test. */
const sheet = (over = {}) => {
    const info = {name: 'A', lat, lon: 12.7, elev: 1500, tz: TZ, trees: false} as unknown as SunBlock['info']
    const block: SunBlock = {info, edges: [{id: 7, name: 'Hohe Wand', start: 0, count: 1}], lon: new Float64Array([12.7]), lat: new Float64Array([lat]),
        aspect: new Uint8Array([0]), horizon: new Uint8Array(DIRS).fill(255)}
    const slot = createSlotStore({ymd: YMD, minutes: 600})
    const model: SunModel = {available: true, resort: info, block, status: 'ready', slot, setSlot: () => {}, now: () => {}, edge: 0, selectEdge: () => {}, source: 'network', ageMs: 0,
        forecast: {fetchedAt: 0, hours: Array.from({length: 24}, (_, h) => ({t: `${YMD}T${String(h).padStart(2, '0')}:00`, temp: -4, cloud: 0, snow: 0}))}}
    vi.stubGlobal('navigator', {language: 'en'})
    render(<LangProvider><SunSheet model={model} open onClose={() => {}} lang="en" snow={{place: {at: [lat, 12.7], run: 'way1', aspect: 0, slope: 30}, slope: true}} {...over}/></LangProvider>)
    return slot
}
const answer = (status: number, data: object = {}) => { lat += 0.1; vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(data), {status}))) }
const OLD = 'Snow likely stays hard and cold'
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('says what the snow is like at the time of the slider, with one question', async () => {
    const start = localToDate(TZ, YMD, 0).getTime() / 1000
    answer(200, {start, points: Array.from({length: 24}, (_, h) => h < 12 ? 1 : h < 15 ? 3 : null)})
    const onOwnWeather = vi.fn(), slot = sheet({onOwnWeather})
    expect(screen.getByTestId('snow-wait')).toBeTruthy()
    expect(screen.queryByText(OLD)).toBeNull()
    await waitFor(() => expect(screen.getByTestId('snow-said').textContent).toContain('Probably hard'))
    expect(screen.getByText('In shade all day')).toBeTruthy()
    expect(screen.queryByText(OLD)).toBeNull()
    expect(screen.queryByRole('button', {name: 'Yes'})).toBeNull()
    fireEvent.click(screen.getByTestId('own-weather'))
    expect(onOwnWeather).toHaveBeenCalledTimes(1)
    act(() => slot.set({ymd: YMD, minutes: 725}))
    expect(screen.getByTestId('snow-said').textContent).toContain('Probably heavy')
    act(() => slot.set({ymd: YMD, minutes: 960}))
    expect(screen.getByText(OLD)).toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(1)
})
it('keeps the older sentences when nobody can say, and with an older server', async () => {
    for (const [status, data] of [[503, {}], [200, {point: 1, people: null, last: null}]] as const) {
        answer(status, data)
        sheet()
        expect(await screen.findByText(OLD)).toBeTruthy()
        expect(screen.queryByTestId('snow')).toBeNull()
        cleanup()
    }
})
it('is the tile of the slope at the present hour, with what skiers say, and only the estimate later', async () => {
    vi.useFakeTimers({toFake: ['Date'], now: localToDate(TZ, YMD, 605)})
    lat += 0.1
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        asked.push(url)
        return new Response(JSON.stringify(url.includes('hours=1') ? {start: localToDate(TZ, YMD, 0).getTime() / 1000, points: Array.from({length: 24}, () => 1)}
            : {point: 1, people: {point: 0, n: 2, at: Date.now() / 1000}, last: null}), {status: 200})
    }))
    const slot = sheet()
    await waitFor(() => expect(screen.getByTestId('snow-said').textContent).toContain('Icy2 skiers say so'))
    expect(asked.map(u => new URL(u).searchParams.get('slope'))).toEqual(['30', '30'])
    expect(asked.map(u => new URL(u).searchParams.get('run')).sort()).toEqual(['sun', 'way1'])
    act(() => slot.set({ymd: YMD, minutes: 660}))
    expect(screen.getByTestId('snow-said').textContent).toContain('Probably hard')
})
it('has only the estimate where no slope is known, and waits while its numbers are on their way', async () => {
    vi.useFakeTimers({toFake: ['Date'], now: localToDate(TZ, YMD, 605)})
    answer(200, {start: localToDate(TZ, YMD, 0).getTime() / 1000, points: Array.from({length: 24}, () => 1)})
    sheet({snow: {place: {at: [lat, 12.7], run: 'sun', aspect: 0, slope: null}, slope: false}})
    await screen.findByText('Probably hard')
    expect(fetch).toHaveBeenCalledTimes(1)
    cleanup()
    sheet({snow: 'wait'})
    expect(screen.getByTestId('snow-wait')).toBeTruthy()
    expect(screen.queryByText(OLD)).toBeNull()
})
it('asks nothing without the day server', () => {
    answer(200)
    sheet({snow: null})
    expect(screen.getByText(OLD)).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
})

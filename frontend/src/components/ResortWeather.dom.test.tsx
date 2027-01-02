// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import type {Resort} from '../resort/resorts'
import {addDays, localParts} from '../sun/clock'
import ResortWeather, {WeatherTile} from './ResortWeather'

vi.mock('../live/client', async original => ({...await original<object>(), LIVE_URL: 'https://live.example'}))

const RESORT: Resort = {id: 'a1', slug: 'berg', name: 'Berg', country: 'AT', box: [12, 47, 12.2, 47.2], recordings: 0, marked: 1, runs: [], estimated: true}
let n = 0
const day = (ymd: string, over = {}) => ({ymd, today: false, sky: 'snow' as const, temp: -1.4, snow: 6.6, ...over})
const show = (ui: JSX.Element, language = 'en') => { vi.stubGlobal('navigator', {language}); return render(<LangProvider>{ui}</LangProvider>) }
const card = (over: Partial<Resort> = {}) => show(<ResortWeather resort={{...RESORT, ...over}} urls={{areas: `u://areas${n++}`}}/>)

function answers(forecast: boolean) {
    const today = localParts(new Date(), 'Europe/Vienna').ymd
    const time = Array.from({length: 168}, (_, i) => `${addDays(today, Math.floor(i / 24) - 1)}T${String(i % 24).padStart(2, '0')}:00`)
    const col = (v: number) => time.map(() => v)
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
        if (u.startsWith('u://')) return {ok: true, json: async () => ({areas: [{id: 'a1', name: 'Berg', lat: 47.1, lon: 12.1, elev: 1560}]})}
        if (!forecast) throw new Error('offline')
        return {ok: true, json: async () => ({age: 0, own: true, source: 'own', hourly: {time, temperature_2m: col(-3), cloud_cover_low: col(0), cloud_cover_mid: col(0), snowfall: col(0.25), rain: col(0), showers: col(0)}})}
    }))
}
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('holds the place, then shows five days', async () => {
    answers(true)
    card()
    expect(screen.getByTestId('resort-weather-wait')).toBeTruthy()
    const tile = await screen.findByTestId('resort-weather')
    expect(screen.getAllByTestId('weather-day')).toHaveLength(5)
    expect(tile.textContent).toMatch(/^Weather at 1,560 m above sea level/)
    expect([...tile.querySelectorAll('li[aria-hidden]')].map(x => x.textContent)).toEqual(['Temperature at noon', 'New snow since the afternoon before'])
    expect(tile.textContent).toContain('−3°, New snow since the afternoon before 6 cm')
    expect(screen.queryByTestId('resort-weather-wait')).toBeNull()
    expect(tile.querySelector('[data-testid="own-weather"]')).toBeTruthy()
})
it('has the check of our own weather server, only when that made the forecast, and a tap explains it', () => {
    const onOwnWeather = vi.fn()
    show(<WeatherTile days={[day('2026-12-28')]} elev={980} ageMs={0} own onOwnWeather={onOwnWeather}/>)
    const check = screen.getByRole('button', {name: 'From our own weather server, with Open-Meteo data'})
    expect(check.parentElement!.textContent).toBe('level ')
    fireEvent.click(check)
    expect(onOwnWeather).toHaveBeenCalledTimes(1)
    cleanup()
    show(<WeatherTile days={[day('2026-12-28')]} elev={980} ageMs={0}/>)
    expect(screen.queryByRole('button')).toBeNull()
})
it('is gone where there is no forecast, and for a lift pass', async () => {
    answers(false)
    const {container} = card()
    await waitFor(() => expect(container.innerHTML).toBe(''))
    cleanup()
    expect(card({pass: true}).container.innerHTML).toBe('')
})
it('says each day in full to a screen reader', () => {
    const {container} = show(<WeatherTile days={[day('2026-12-27', {today: true}), day('2026-12-28', {sky: 'rain', temp: -0.2, snow: 0.2})]} elev={980} ageMs={0}/>)
    const said = [...container.querySelectorAll('li:not([aria-hidden])')].map(li => { li.querySelectorAll('[aria-hidden]').forEach(x => x.remove()); return li.textContent })
    expect(said).toEqual(['Today: snow, Temperature at noon −1°, New snow since the afternoon before 7 cm', 'Monday: rain, Temperature at noon 0°, New snow since the afternoon before 0 cm'])
})
it('is in Hungarian too, and says how old an old forecast is', () => {
    const {container} = show(<WeatherTile days={[day('2026-12-30')]} elev={1560} ageMs={5 * 3600_000}/>, 'hu')
    expect(container.textContent).toContain('Sze')
    expect(container.textContent).toMatch(/^Időjárás 1\s?560 méteres magasságbanelőrejelzés 5 órával ezelőttről/)
})

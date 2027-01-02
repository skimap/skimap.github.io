// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {noteFix} from '../map/position'
import type {SnowCard, SnowPlace} from '../snow/snow'
import SnowTile, {SnowFace} from './SnowTile'

vi.hoisted(() => vi.stubEnv('VITE_DAY_URL', 'https://day.example'))
const NOW = 1_800_000_000_000
let run = 0
const place = (): SnowPlace => ({at: [47.2, 12.7], run: `t${run}`, aspect: 180, slope: 30})
const card = (over: Partial<SnowCard> = {}): SnowCard => ({point: 1, people: null, last: null, ...over})
const wrap = (ui: JSX.Element, language = 'en') => { vi.stubGlobal('navigator', {language, ...location_}); return render(<LangProvider>{ui}</LangProvider>) }
const face = (c: SnowCard, over = {}, language = 'en') => wrap(<SnowFace card={c} mine={null} near="here" onFind={() => {}} onSay={() => {}} now={NOW} {...over}/>, language)
const said = () => screen.getByTestId('snow-said').textContent
const thumb = (yes: boolean) => screen.getByRole('button', {name: yes ? 'Yes' : 'No'})
const pressed = (b: HTMLElement) => b.getAttribute('aria-pressed') === 'true'

/** What the browser says about the phone's place. */
let location_: object = {}
const where = (state: string, at: [number, number] | null) => {
    location_ = {permissions: {query: async () => ({state})}, geolocation: {getCurrentPosition: (ok: (p: object) => void, bad: (e: object) => void) =>
        at ? ok({coords: {latitude: at[0], longitude: at[1]}}) : bad({code: 1, PERMISSION_DENIED: 1})}}
}
const HERE: [number, number] = [47.201, 12.701], FAR: [number, number] = [47.3, 12.7]
let bodies: {shown: number; by: string; point: number}[] = []
const server = (get: object | number, post: object | number | 'offline' = get) => vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => {
    const a = init.method === 'POST' ? post : get
    if (init.method === 'POST') bodies.push(JSON.parse(init.body as string) as typeof bodies[0])
    if (a === 'offline') throw new TypeError('no signal')
    return new Response(JSON.stringify(typeof a === 'number' ? {} : a), {status: typeof a === 'number' ? a : 200})
}))
beforeEach(() => { localStorage.clear(); bodies = []; run++; noteFix(0, 0, 0) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); location_ = {} })

it('says what the weather makes probable', () => {
    face(card())
    expect(said()).toBe('Probably hardEstimate from the weather ')
    cleanup()
    face(card(), {}, 'hu')
    expect(said()).toBe('Valószínűleg keményBecslés az időjárásból ')
})
it('says what several skiers say, and what the weather had made us expect', () => {
    face(card({people: {point: 0, n: 3, at: NOW / 1000 - 1200}, last: {point: 0, at: NOW / 1000 - 1200}}))
    expect(said()).toBe('Icy3 skiers say so · the last 20 min ago')
    expect(screen.getByTestId('snow').textContent).toContain('From the weather we expected: hard.')
    expect(screen.queryByTestId('snow-one')).toBeNull()
})
it('has the check of our own weather server on what the weather says, not on what skiers say', () => {
    const onOwnWeather = vi.fn()
    face(card(), {onOwnWeather})
    fireEvent.click(screen.getByTestId('snow-said').querySelector('[data-testid="own-weather"]')!)
    expect(onOwnWeather).toHaveBeenCalledTimes(1)
    cleanup()
    face(card({people: {point: 0, n: 3, at: NOW / 1000}}))
    expect(screen.getByTestId('own-weather').closest('p')!.textContent).toContain('From the weather we expected')
})
it('says what one skier says below, only when it is something else', () => {
    face(card({last: {point: 0, at: NOW / 1000 - 7300}}))
    expect(said()).toContain('Probably hard')
    expect(screen.getByTestId('snow-one').textContent).toBe('One skier says: icy, 2 h ago.')
    cleanup()
    face(card({last: {point: 1, at: NOW / 1000}}))
    expect(screen.queryByTestId('snow-one')).toBeNull()
})
it('No opens the scale, where the shown point cannot be picked', () => {
    const onSay = vi.fn()
    const {container} = face(card(), {onSay})
    expect([thumb(true), thumb(false)].some(pressed)).toBe(false)
    fireEvent.click(thumb(false))
    expect(onSay).not.toHaveBeenCalled()
    const points = [...container.querySelectorAll<HTMLButtonElement>('[data-point]')]
    expect(points.map(p => p.textContent)).toEqual(['Icy', 'Hard', 'Perfect', 'Heavy', 'Slushy'])
    expect(points.map(p => p.disabled)).toEqual([false, true, false, false, false])
    fireEvent.click(points[4])
    expect(onSay).toHaveBeenCalledWith(4)
})
it('asks for the place only after a tap where the phone was never asked, and not at all where it is refused', async () => {
    server(card())
    where('prompt', HERE)
    wrap(<SnowTile place={place()}/>)
    fireEvent.click(await screen.findByRole('button', {name: 'I’m here, I’ll tell you'}))
    await waitFor(() => thumb(true))
    cleanup(); run++; noteFix(0, 0, 0)
    where('prompt', FAR)
    wrap(<SnowTile place={place()}/>)
    fireEvent.click(await screen.findByRole('button', {name: /I’m here/}))
    expect(await screen.findByText('You can only answer near the slope.')).toBeTruthy()
    cleanup(); run++; noteFix(0, 0, 0)
    where('denied', HERE)
    wrap(<SnowTile place={place()}/>)
    await screen.findByTestId('snow')
    await new Promise(r => setTimeout(r))
    expect(screen.getAllByRole('button').map(b => b.dataset.testid)).toEqual(['own-weather'])
})
it('away from the slope it only says what it expects', async () => {
    server(card())
    where('granted', FAR)
    wrap(<SnowTile place={place()}/>)
    await screen.findByTestId('snow')
    await new Promise(r => setTimeout(r))
    expect(screen.getAllByRole('button').map(b => b.dataset.testid)).toEqual(['own-weather'])
    expect(screen.getByTestId('snow').textContent).not.toContain('You can only answer')
})
it('sends a Yes, then a change of mind, and shows what the server makes of it', async () => {
    server(card(), card({people: {point: 0, n: 2, at: Date.now() / 1000}, last: {point: 0, at: Date.now() / 1000}}))
    where('granted', HERE)
    const {container} = wrap(<SnowTile place={place()}/>)
    expect(screen.getByTestId('snow-wait')).toBeTruthy()
    await waitFor(() => thumb(false))
    fireEvent.click(thumb(false))
    fireEvent.click(container.querySelector('[data-point="0"]')!)
    await waitFor(() => expect(said()).toContain('2 skiers say so · the last just now'))
    expect(bodies[0]).toMatchObject({shown: 1, by: 'model', point: 0})
    expect(pressed(thumb(true))).toBe(true) // the headline now says what they said
    expect(screen.getByText(/^Thanks! Your answer counts for 3 hours\. You can change it until \d+:\d\d, and answer again after that\.$/)).toBeTruthy()
    fireEvent.click(thumb(false))
    fireEvent.click(container.querySelector('[data-point="3"]')!)
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]).toMatchObject({shown: 1, by: 'model', point: 3})
})
it('says that an answer waits for signal, and remembers it when the card opens again', async () => {
    server(card(), 'offline')
    where('granted', HERE)
    wrap(<SnowTile place={place()}/>)
    await waitFor(() => thumb(true))
    fireEvent.click(thumb(true))
    expect(await screen.findByText('Thanks! It will be sent once you have signal.')).toBeTruthy()
    cleanup()
    wrap(<SnowTile place={place()}/>)
    await waitFor(() => expect(pressed(thumb(true))).toBe(true))
})
it('is gone where nobody can say: an older server, no weather', async () => {
    for (const status of [404, 503]) {
        run++
        server(status)
        const {container} = wrap(<SnowTile place={place()}/>)
        await waitFor(() => expect(container.innerHTML).toBe(''))
        cleanup()
    }
})
it('as a row: the question opens in the same tile, under the same headline', async () => {
    const onSay = vi.fn(), onOwnWeather = vi.fn()
    face(card(), {row: true, onSay, onOwnWeather})
    const row = screen.getByTestId('snow-open')
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('button', {name: 'Probably hard'})).toBe(row)
    expect(screen.queryByRole('button', {name: 'Yes'})).toBeNull()
    fireEvent.click(screen.getByTestId('own-weather'))
    expect(onOwnWeather).toHaveBeenCalledTimes(1)
    expect(row.getAttribute('aria-expanded')).toBe('false') // the check is not a tap on the row
    fireEvent.click(row)
    fireEvent.click(thumb(true))
    expect(onSay).toHaveBeenCalledWith(1)
    expect(screen.getAllByTestId('snow')).toHaveLength(1)
    expect(screen.getAllByText('Probably hard')).toHaveLength(1)
})
it('as a row: nothing opens away from the slope, and a tap that asked for the place says why not', () => {
    face(card({last: {point: 0, at: NOW / 1000}}), {row: true, near: 'away'})
    expect(screen.queryByTestId('snow-open')).toBeNull()
    expect(screen.getByTestId('snow-one').textContent).toContain('icy')
    cleanup()
    face(card(), {row: true, near: 'away', asked: true})
    fireEvent.click(screen.getByTestId('snow-open'))
    expect(screen.getByRole('status').textContent).toBe('You can only answer near the slope.')
    cleanup()
    const onFind = vi.fn()
    face(card(), {row: true, near: 'ask', onFind})
    fireEvent.click(screen.getByTestId('snow-open'))
    fireEvent.click(screen.getByRole('button', {name: /I’m here/}))
    expect(onFind).toHaveBeenCalledTimes(1)
})

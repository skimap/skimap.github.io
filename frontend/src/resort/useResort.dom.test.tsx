// @vitest-environment jsdom
import {act, renderHook} from '@testing-library/react'
import type maplibregl from 'maplibre-gl'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {PageArea} from './pageArea'
import type {Resort, ResortRun} from './resorts'
import {SETTLE_MS, useResort} from './useResort'

type At = [number, number]
const run = (c: At): ResortRun => ({name: '1', signed: 0, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: 's1', c})
const resort = (slug: string, [lon, lat]: At, over: Partial<Resort> = {}): Resort =>
    ({id: slug, slug, name: slug, box: [lon - 0.03, lat - 0.03, lon + 0.03, lat + 0.03], recordings: 5, marked: 21, runs: [run([lon, lat])], ...over})
const A: At = [12, 47], B: At = [12.05, 47], AWAY: At = [15, 47]
/** Nobody has recorded there: a row in areas.json, a card, and a run on the map. Beside `a`. */
const P: At = [12.02, 47], place = {id: 'p', name: null, unnamed: true, near: 'Lipka', lat: 47, lon: 12.02, slug: 'terep-lipka', card: 'c1'}
const card = {format: 1, box: [12.01, 46.99, 12.03, 47.01], runs: [{name: null, signed: 0, len: 500, drop: 90, avg: 18, max: 25, at: 'r1', c: P}]}
const line = (area: string) => ({properties: {area}, geometry: {type: 'LineString' as const, coordinates: [[12.02, 47.01], P, [12.02, 46.99]] as At[]}})
const list = [resort('a', A), resort('b', B), resort('pass', A, {pass: true, box: [11.9, 46.9, 12.1, 47.1]})]

function fakeMap(center: At, zoom: number) {
    const on = {movestart: new Set<() => void>(), moveend: new Set<() => void>(), idle: new Set<() => void>(), sourcedata: new Set<() => void>()}
    const tiles = {loaded: true, runs: [] as {properties: {area: string}; geometry: {type: 'LineString'; coordinates: At[]}}[]}
    const at = {center, zoom}
    const half = () => 0.35 * 2 ** (10 - at.zoom)
    return {
        on: (e: keyof typeof on, f: () => void) => on[e].add(f), off: (e: keyof typeof on, f: () => void) => on[e].delete(f),
        tiles, sourcedata: () => [...on.sourcedata].forEach(f => f()), isSourceLoaded: () => tiles.loaded, getSource: () => ({}), querySourceFeatures: () => tiles.loaded ? tiles.runs : [],
        getZoom: () => at.zoom, getCenter: () => ({lng: at.center[0], lat: at.center[1]}), isMoving: () => false,
        getBounds: () => ({getWest: () => at.center[0] - half(), getEast: () => at.center[0] + half(), getSouth: () => at.center[1] - half(), getNorth: () => at.center[1] + half()}),
        getContainer: () => ({clientWidth: 375, clientHeight: 812}), getBearing: () => 0, fitBounds: vi.fn(), flyTo: vi.fn(),
        start: (e: object = {}) => on.movestart.forEach(f => (f as (e: object) => void)(e)),
        go(center: At, zoom: number) { at.center = center; at.zoom = zoom; on.movestart.forEach(f => (f as (e: object) => void)({})); on.moveend.forEach(f => f()) },
    }
}

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(SETTLE_MS + 20) })
let n = 0
async function setup(center: At = AWAY, zoom = 13) {
    const fetchFn = vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(
        url.endsWith('/areas.json') ? {areas: [place]} : url.endsWith('/c1.json') ? card : {format: 1, resorts: list}))))
    vi.stubGlobal('fetch', fetchFn)
    const map = fakeMap(center, zoom), url = `https://t/${++n}/resorts.json`, areasUrl = `https://t/${n}/areas.json`, fns = {onOpen: vi.fn(), onUnknown: vi.fn()}
    const hook = renderHook((p: {open: boolean; quiet: boolean}) => useResort({map: map as unknown as maplibregl.Map, url, areasUrl, wide: false, ...fns, ...p}), {initialProps: {open: false, quiet: false}})
    await settle()
    const go = async (c: At, z: number) => { act(() => map.go(c, z)); await settle() }
    return {map, go, fetchFn, set: hook.rerender, now: () => hook.result.current, slug: () => hook.result.current.resort?.slug ?? null}
}
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('comes with zooming in, changes with the area and goes with zooming out or away', async () => {
    const t = await setup(A, 8)
    expect(t.slug()).toBeNull()
    expect(t.fetchFn).not.toHaveBeenCalled() // the whole region needs no list
    await t.go(A, 13)
    expect([t.slug(), t.now().offered]).toEqual(['a', true])
    await t.go(B, 13)
    expect(t.slug()).toBe('b')
    await t.go(B, 9.5)
    expect(t.slug()).toBeNull()
    await t.go(A, 13)
    await t.go(AWAY, 13)
    expect(t.slug()).toBeNull()
})

it('is there when the app opens inside an area', async () => {
    expect((await setup(A, 13)).slug()).toBe('a')
})

it('waits until the map stands still', async () => {
    const t = await setup()
    act(() => { t.map.go(A, 13); t.map.start() })
    await settle()
    expect(t.slug()).toBeNull()
})

it('stays away while something else goes on, and comes back after', async () => {
    const t = await setup(A, 13)
    t.set({open: false, quiet: true})
    expect(t.slug()).toBeNull()
    await t.go(B, 13)
    expect(t.slug()).toBeNull()
    t.set({open: false, quiet: false})
    await settle()
    expect(t.slug()).toBe('b')
})

it('once closed comes again only when it is asked for', async () => {
    const t = await setup(A, 13)
    act(() => t.now().close())
    expect(t.slug()).toBeNull()
    await t.go(AWAY, 13)
    await t.go(A, 13)
    expect(t.slug()).toBeNull()
    await t.go(B, 13)
    expect(t.slug()).toBe('b')
    act(() => t.now().pick({id: 'a', name: 'a', at: [47, 12]}))
    await t.go(A, 13)
    expect([t.slug(), t.now().offered]).toEqual(['a', false])
    await t.go(AWAY, 13)
    await t.go(A, 13)
    expect(t.slug()).toBe('a')
})

it('a picked area stays while the map is at it or beside it, until another one is zoomed into', async () => {
    const t = await setup(A, 13)
    act(() => t.now().pick({id: 'b', name: 'b', at: [47, 12.05]}))
    await t.go([12.026, 47], 13) // nearer to a run of b by a hair, and at both
    await t.go([12.024, 47], 13)
    expect(t.slug()).toBe('b')
    await t.go(B, 9.5) // further out than the zoom that brings a line
    expect(t.slug()).toBe('b')
    await t.go(A, 13)
    expect(t.slug()).toBe('a')
    act(() => t.now().pick({id: 'pass', name: 'pass', at: [47, 12]}))
    await t.go(A, 13)
    expect(t.slug()).toBe('pass')
})

it('its page opened from the line keeps the area until the map moves after it', async () => {
    const t = await setup(A, 13)
    t.set({open: true, quiet: true})
    await t.go(B, 13) // a run of the page was shown
    expect(t.slug()).toBe('a')
    t.set({open: false, quiet: false})
    await settle()
    expect([t.slug(), t.now().offered]).toEqual(['a', false])
    await t.go(B, 13)
    expect(t.slug()).toBe('b')
})

it('names an area nobody has recorded by the runs on the map, not its recorded neighbour', async () => {
    const t = await setup(AWAY, 13)
    t.map.tiles.runs = [line('p'), line('a')] // a run of a recorded area without recordings is no other area
    await t.go(P, 13)
    expect([t.slug(), t.now().offered, t.now().resort?.estimated]).toEqual(['terep-lipka', true, true])
    const first = t.now().resort
    await t.go([12.021, 47], 13)
    expect(t.now().resort).toBe(first)
    await t.go(A, 13)
    expect(t.slug()).toBe('a')
    await t.go(P, 13)
    act(() => t.now().close())
    await t.go(AWAY, 13)
    await t.go(P, 13)
    expect(t.slug()).toBeNull()
})

it('finds such an area once its tiles are there', async () => {
    const t = await setup(AWAY, 13)
    t.map.tiles.runs = [line('p')]
    t.map.tiles.loaded = false
    await t.go(P, 13)
    expect(t.slug()).toBeNull() // not the recorded neighbour in the meantime
    act(() => t.map.sourcedata())
    expect(t.slug()).toBeNull()
    t.map.tiles.loaded = true
    await act(async () => { t.map.sourcedata(); await vi.advanceTimersByTimeAsync(1) })
    expect(t.slug()).toBe('terep-lipka')
})

it('keeps the line of such an area while the tiles of the next view load', async () => {
    const t = await setup(AWAY, 13)
    t.map.tiles.runs = [line('p')]
    await t.go(P, 13)
    t.map.tiles.loaded = false
    await t.go([12.022, 47], 13)
    expect(t.slug()).toBe('terep-lipka')
    await t.go(AWAY, 13)
    expect(t.slug()).toBeNull()
})

const picked = async (t: Awaited<ReturnType<typeof setup>>, by: {id?: string; name: string; at: [number, number]}) => {
    act(() => t.now().pick(by, true))
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
}
it('shows the whole of a ski area that is picked in the search, clear of the field and the bottom bar', async () => {
    const t = await setup()
    await picked(t, {id: 'a', name: 'a', at: [47, 12]})
    expect(t.map.fitBounds).toHaveBeenCalledTimes(1)
    const [box, options] = t.map.fitBounds.mock.calls[0]
    expect(box).toEqual([[11.97, 46.97], [12.03, 47.03]])
    expect(options.padding.top).toBeGreaterThanOrEqual(120)
    expect(options.padding.bottom).toBeGreaterThanOrEqual(70)
    expect(options.padding.bottom).toBeLessThan(200) // no card is open
})
it('goes to a picked place without a page as before', async () => {
    const t = await setup()
    await picked(t, {id: 'zzz', name: 'zzz', at: [50, 20]})
    expect(t.map.flyTo.mock.calls[0][0]).toMatchObject({center: [20, 50], zoom: 13})
    expect(t.map.fitBounds).not.toHaveBeenCalled()
})
it('leaves the map alone once the person has moved it', async () => {
    const t = await setup()
    act(() => { t.now().pick({id: 'a', name: 'a', at: [47, 12]}, true); t.map.start({originalEvent: {}}) })
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
    expect(t.map.fitBounds).not.toHaveBeenCalled()
})
it('does not move the map for a pick that moves it itself', async () => {
    const t = await setup()
    act(() => t.now().pick({id: 'a', name: 'a', at: [47, 12]}))
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
    expect(t.map.flyTo).not.toHaveBeenCalled()
    expect(t.map.fitBounds).not.toHaveBeenCalled()
})

const opened = async (t: Awaited<ReturnType<typeof setup>>, there?: PageArea, moved = false) => {
    act(() => { t.now().openSlug('a', there); if (moved) t.map.start({originalEvent: {}}) })
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
}
it('shows the whole area of a link', async () => {
    const t = await setup()
    await opened(t)
    expect(t.slug()).toBe('a')
    expect(t.map.fitBounds.mock.calls[0][0]).toEqual([[11.97, 46.97], [12.03, 47.03]])
})
it('goes to the area even if the map was touched before the area was found', async () => {
    const t = await setup()
    await opened(t, undefined, true)
    expect(t.map.fitBounds).toHaveBeenCalledTimes(1)
})
it('does not pull the map back once the person has moved it from the area it started at', async () => {
    const t = await setup(A, 13)
    await opened(t, {box: list[0].box}, true)
    expect(t.slug()).toBe('a')
    expect(t.map.fitBounds).not.toHaveBeenCalled()
})
it('offers no neighbour while the card of the link is on its way', async () => {
    const t = await setup(AWAY, 13)
    let answer = (_: Response) => { /* set below */ }
    t.fetchFn.mockImplementation((url: string) => url.endsWith('/slow.json') ? new Promise<Response>(r => { answer = r }) : Promise.resolve(new Response(JSON.stringify({areas: [{...place, card: 'slow'}]}))))
    act(() => t.now().openSlug('terep-lipka'))
    await t.go(A, 13)
    expect(t.slug()).toBeNull()
    await act(async () => { answer(new Response(JSON.stringify(card))); await vi.advanceTimersByTimeAsync(5) })
    expect([t.slug(), t.now().offered]).toEqual(['terep-lipka', false])
})
it('opens the card of an area that nobody has recorded from what its page holds, without the lists', async () => {
    const t = await setup(AWAY, 8)
    const lists = () => t.fetchFn.mock.calls.filter(([url]) => url.endsWith('s.json')).length
    act(() => t.now().openSlug('terep-lipka', {box: [12.02, 47, 12.02, 47], row: {...place, name: '', unnamed: true, country: null}}))
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
    expect([t.slug(), lists()]).toEqual(['terep-lipka', 0])
    expect(t.map.fitBounds).toHaveBeenCalledTimes(1) // now its size is known
})
it('asks the lists when the card that the page names is gone', async () => {
    const t = await setup(AWAY, 8)
    t.fetchFn.mockImplementation((url: string) => Promise.resolve(url.endsWith('/gone.json') ? new Response('', {status: 404})
        : new Response(JSON.stringify(url.endsWith('/areas.json') ? {areas: [{...place, card: 'new'}]} : url.endsWith('/new.json') ? card : {format: 1, resorts: list}))))
    act(() => t.now().openSlug('terep-lipka', {box: [12.02, 47, 12.02, 47], row: {...place, name: '', unnamed: true, country: null, card: 'gone'}}))
    await act(async () => { await vi.advanceTimersByTimeAsync(5) })
    expect(t.slug()).toBe('terep-lipka')
})

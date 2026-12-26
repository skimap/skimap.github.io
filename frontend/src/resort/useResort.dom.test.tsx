// @vitest-environment jsdom
import {act, renderHook} from '@testing-library/react'
import type maplibregl from 'maplibre-gl'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {Resort, ResortRun} from './resorts'
import {SETTLE_MS, useResort} from './useResort'

type At = [number, number]
const run = (c: At): ResortRun => ({name: '1', signed: 0, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: 's1', c})
const resort = (slug: string, [lon, lat]: At, over: Partial<Resort> = {}): Resort =>
    ({id: slug, slug, name: slug, box: [lon - 0.03, lat - 0.03, lon + 0.03, lat + 0.03], recordings: 5, marked: 21, runs: [run([lon, lat])], ...over})
const A: At = [12, 47], B: At = [12.05, 47], AWAY: At = [15, 47]
const list = [resort('a', A), resort('b', B), resort('pass', A, {pass: true, box: [11.9, 46.9, 12.1, 47.1]})]

function fakeMap(center: At, zoom: number) {
    const on = {movestart: new Set<() => void>(), moveend: new Set<() => void>()}
    const at = {center, zoom}
    const half = () => 0.35 * 2 ** (10 - at.zoom)
    return {
        on: (e: keyof typeof on, f: () => void) => on[e].add(f), off: (e: keyof typeof on, f: () => void) => on[e].delete(f),
        getZoom: () => at.zoom, getCenter: () => ({lng: at.center[0], lat: at.center[1]}), isMoving: () => false,
        getBounds: () => ({getWest: () => at.center[0] - half(), getEast: () => at.center[0] + half(), getSouth: () => at.center[1] - half(), getNorth: () => at.center[1] + half()}),
        getContainer: () => ({clientWidth: 375, clientHeight: 812}), getBearing: () => 0, fitBounds: vi.fn(), flyTo: vi.fn(),
        start: () => on.movestart.forEach(f => f()),
        go(center: At, zoom: number) { at.center = center; at.zoom = zoom; on.movestart.forEach(f => f()); on.moveend.forEach(f => f()) },
    }
}

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(SETTLE_MS + 20) })
let n = 0
async function setup(center: At = AWAY, zoom = 13) {
    const fetchFn = vi.fn(() => Promise.resolve(new Response(JSON.stringify({format: 1, resorts: list}))))
    vi.stubGlobal('fetch', fetchFn)
    const map = fakeMap(center, zoom), url = `https://t/${++n}/resorts.json`, fns = {onOpen: vi.fn(), onUnknown: vi.fn()}
    const hook = renderHook((p: {open: boolean; quiet: boolean}) => useResort({map: map as unknown as maplibregl.Map, url, wide: false, ...fns, ...p}), {initialProps: {open: false, quiet: false}})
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

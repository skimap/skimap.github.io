// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react'
import type maplibregl from 'maplibre-gl'
import {afterEach, expect, it, vi} from 'vitest'
import {useHuts} from './useHuts'

afterEach(() => vi.unstubAllGlobals())

function fakeMap(zoom: number) {
    const on = new Set<() => void>()
    const map = {zoom, getZoom: () => map.zoom, on: (_: string, f: () => void) => on.add(f), off: (_: string, f: () => void) => on.delete(f), moved: () => [...on].forEach(f => f()), on_: on}
    return map
}
const as = (m: ReturnType<typeof fakeMap>) => m as unknown as maplibregl.Map
const file = () => Promise.resolve(new Response(JSON.stringify({format: 1, huts: [[47, 12, 'r', 'Alm']]})))

it('asks for the list only when the map comes near, and tries again after a failure', async () => {
    const fetchFn = vi.fn().mockImplementationOnce(() => Promise.reject(new Error('no signal'))).mockImplementation(file)
    vi.stubGlobal('fetch', fetchFn)
    const map = fakeMap(8)
    const {result} = renderHook(() => useHuts(as(map), 'https://t/1/huts.json', true))
    act(() => map.moved())
    expect(fetchFn).not.toHaveBeenCalled()
    map.zoom = 12.5
    act(() => map.moved())
    expect(fetchFn).toHaveBeenCalledTimes(1)
    await act(async () => { await Promise.resolve() })
    expect(result.current.features).toHaveLength(0)
    await waitFor(() => { map.moved(); expect(result.current.features).toHaveLength(1) })
    expect(map.on_.size).toBe(0)
})

it('asks for nothing while the switch is off', () => {
    const fetchFn = vi.fn().mockImplementation(file)
    vi.stubGlobal('fetch', fetchFn)
    renderHook(() => useHuts(as(fakeMap(15)), 'https://t/2/huts.json', false))
    expect(fetchFn).not.toHaveBeenCalled()
})

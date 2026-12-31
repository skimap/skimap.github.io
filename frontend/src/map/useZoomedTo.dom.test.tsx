// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react'
import type maplibregl from 'maplibre-gl'
import {afterEach, describe, expect, it} from 'vitest'
import {useZoomedTo} from './useZoomedTo'

function fakeMap(zoom: number) {
    const heard = new Set<() => void>()
    const map = {
        getZoom: () => zoom,
        on: (_: string, f: () => void) => { heard.add(f) },
        off: (_: string, f: () => void) => { heard.delete(f) },
    } as unknown as maplibregl.Map
    return {map, heard, zoomTo: (z: number) => act(() => { zoom = z; heard.forEach(f => f()) })}
}

afterEach(cleanup)

describe('useZoomedTo', () => {
    it('is true once the map has come that near, and stays so', () => {
        const {map, heard, zoomTo} = fakeMap(4.8)
        const {result} = renderHook(() => useZoomedTo(map, 6))
        expect(result.current).toBe(false)
        zoomTo(5.9)
        expect(result.current).toBe(false)
        zoomTo(6)
        expect(result.current).toBe(true)
        expect(heard.size).toBe(0)
        zoomTo(4)
        expect(result.current).toBe(true)
    })
    it('is true at once for a map that opens near, and false without a map', () => {
        expect(renderHook(() => useZoomedTo(fakeMap(13).map, 6)).result.current).toBe(true)
        expect(renderHook(() => useZoomedTo(null, 6)).result.current).toBe(false)
    })
})

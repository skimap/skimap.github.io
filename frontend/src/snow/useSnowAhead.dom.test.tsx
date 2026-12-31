// @vitest-environment jsdom
import {act, renderHook} from '@testing-library/react'
import type maplibregl from 'maplibre-gl'
import {beforeEach, expect, it, vi} from 'vitest'
import {useSnowAhead} from './useSnowAhead'

const {snowAhead} = vi.hoisted(() => ({snowAhead: vi.fn()}))
vi.mock('./snow', () => ({snowAhead}))
beforeEach(() => snowAhead.mockClear())

function fakeMap() {
  const on = new Set<() => void>()
  const map = {at: {lng: 11.9, lat: 46.6}, zoom: 13, getZoom: () => map.zoom, getCenter: () => map.at, on: (_: string, f: () => void) => on.add(f), off: (_: string, f: () => void) => on.delete(f),
    moved: () => act(() => on.forEach(f => f())), heard: on}
  return map
}

it('says where the map rests while it shows a ski area', () => {
  const map = fakeMap(), as = map as unknown as maplibregl.Map
  const {rerender, unmount} = renderHook(({area}: {area: boolean}) => useSnowAhead(as, area), {initialProps: {area: false}})
  map.moved()
  expect(snowAhead).not.toHaveBeenCalled()
  rerender({area: true})
  expect(snowAhead.mock.calls).toEqual([[[46.6, 11.9]]])
  map.at = {lng: 12.1, lat: 46.6}
  map.moved()
  expect(snowAhead).toHaveBeenLastCalledWith([46.6, 12.1])
  map.zoom = 8 // zoomed out to the whole country: the area may still be in sight
  map.moved()
  expect(snowAhead).toHaveBeenCalledTimes(2)
  unmount()
  expect(map.heard.size).toBe(0)
})

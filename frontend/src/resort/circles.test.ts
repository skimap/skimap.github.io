import {afterEach, describe, expect, it, vi} from 'vitest'
import {circlePoint, otherAreas, watchOthers, watchRecorded, type Circle, type ZoomedMap} from './circles'

const row = (slug: string, name: string, box: number[]) => ({id: slug, slug, name, box, recordings: 1, marked: 1,
    runs: [{name: 'a', signed: 0, len: 1, avg: 1, max: 1, sections: 1, steeper: 0, rec: 1, at: 'x', c: [1, 1]}]})
const file = JSON.stringify({format: 1, resorts: [row('hochkar', 'Hochkar', [14.9, 47.7, 15, 47.8]),
    row('sp', 'Pleso', [20, 49, 20.2, 49.2]), row('sp-2', 'Pleso', [21, 49, 21.2, 49.2])]})
const fakeMap = (zoom: number) => {
    const on = new Set<() => void>()
    const m = {listeners: on, getZoom: () => zoom, on: (_: string, f: () => void) => { on.add(f) }, off: (_: string, f: () => void) => { on.delete(f) },
        move: async (z: number) => { zoom = z; on.forEach(f => f()); await settle() }}
    return m satisfies ZoomedMap
}
const settle = () => new Promise(r => setTimeout(r, 0))

describe('the circles of the zoomed-out map', () => {
    afterEach(() => vi.unstubAllGlobals())
    it('stand for every recorded ski area, two of one name included', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(file)))
        const map = fakeMap(6), got = vi.fn()
        watchRecorded(map, 'https://t/1/resorts.json', got)
        await settle()
        expect(got).toHaveBeenCalledTimes(1)
        const circles = got.mock.calls[0][0] as Circle[]
        expect(circles.map(c => c.name)).toEqual(['Hochkar', 'Pleso', 'Pleso'])
        expect(circles[0].at).toEqual([1, 1])
        expect(map.listeners.size).toBe(0) // once is enough
    })
    it('stand on a slope among the others, not in the empty middle of the box', () => {
        const runs = [[12.68, 47.19], [12.69, 47.2], [12.7, 47.21], [12.78, 47.3]].map(c => ({c}))
        expect(circlePoint({runs, box: [12.6, 47.1, 12.8, 47.4]} as unknown as Parameters<typeof circlePoint>[0])).toEqual([47.2, 12.69])
    })
    it('are not loaded while the map is too near to show them', async () => {
        const load = vi.fn(async () => new Response(file))
        vi.stubGlobal('fetch', load)
        const map = fakeMap(14), got = vi.fn()
        watchRecorded(map, 'https://t/2/resorts.json', got)
        await settle()
        expect(load).not.toHaveBeenCalled()
        await map.move(9)
        expect(got).toHaveBeenCalledTimes(1)
    })
    it('are asked for again after a failure, and an empty list changes nothing', async () => {
        const load = vi.fn<() => Promise<Response>>().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(new Response('{}'))
        vi.stubGlobal('fetch', load)
        const map = fakeMap(6), got = vi.fn()
        watchRecorded(map, 'https://t/3/resorts.json', got)
        await settle()
        await map.move(7)
        expect(load).toHaveBeenCalledTimes(2)
        expect(got).not.toHaveBeenCalled()
    })
    it('are not brought after the map has gone', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(file)))
        const map = fakeMap(6), got = vi.fn()
        watchRecorded(map, 'https://t/4/resorts.json', got)()
        await settle()
        expect(got).not.toHaveBeenCalled()
        expect(map.listeners.size).toBe(0)
    })
})

describe('the names of the ski areas nobody has recorded', () => {
    afterEach(() => vi.unstubAllGlobals())
    const area = (id: string, name: string) => ({id, name, lat: 47, lon: 13, country: 'AT'})
    const both = (areas: unknown[]) => vi.fn(async (url: string) => new Response(url.endsWith('/areas.json') ? JSON.stringify({areas}) : file))
    it('leave out the ones that have a circle', () => {
        const circles: Circle[] = [{id: 'hochkar', name: 'Hochkar', at: [47.7, 14.9]}, {name: 'Archive only', at: [47, 13]}]
        expect(otherAreas([area('hochkar', 'Hochkar Ski'), area('x', 'Archive only'), area('y', 'Jenner')], circles))
            .toEqual([{id: 'y', name: 'Jenner', at: [47, 13]}])
    })
    it('are loaded only at the zooms that show them, and once', async () => {
        const load = both([area('y', 'Jenner')])
        vi.stubGlobal('fetch', load)
        const map = fakeMap(6), got = vi.fn()
        watchOthers(map, 'https://t/5/areas.json', got)
        await settle()
        await map.move(14)
        expect(load).not.toHaveBeenCalled()
        await map.move(9)
        expect(load).toHaveBeenCalledTimes(1)
        expect(got).toHaveBeenCalledTimes(1)
        expect(got.mock.calls[0][0]).toMatchObject([{id: 'y', name: 'Jenner'}])
        expect(map.listeners.size).toBe(0)
    })
})

import {afterEach, describe, expect, it, vi} from 'vitest'
import {circlePoint, watchRecorded, type ZoomedMap} from './circles'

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
        const areas = got.mock.calls[0][0] as Record<string, [number, number]>
        expect(Object.keys(areas)).toHaveLength(3)
        expect(areas.Hochkar).toEqual([1, 1])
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

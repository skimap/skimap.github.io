import {describe, expect, it, vi} from 'vitest'
import {holds} from '../sun/area'
import type {FoundSun} from '../sun/findSun'
import {blockFor} from './useRouteSun'

const info = (name: string, bbox: [number, number, number, number]) => ({name, bbox, lat: 47, lon: 12, elev: 0, tz: 'Europe/Vienna', trees: false, spacing: 20, samples: 0, offset: 0, length: 1})
const found = (dir: 'main' | 'eu', i: ReturnType<typeof info>, block: unknown = {info: i}) => ({dir, info: i, key: i.name, block: block ? async () => block : null}) as unknown as FoundSun

describe('which sun data a route start gets', () => {
    const near = info('Near', [12, 47, 12.1, 47.1]), eu = info('Small', [12.3, 47, 12.4, 47.1])
    it('holds a point in its box and half a kilometre around', () => {
        expect(holds(near, [47.05, 12.05])).toBe(true)
        expect(holds(near, [47.103, 12.05])).toBe(true)
        expect(holds(near, [47.12, 12.05])).toBe(false)
    })
    it('is the recorded area holding it', async () => {
        const find = vi.fn(async () => found('main', near))
        expect((await blockFor([47.05, 12.05], find))?.info.name).toBe('Near')
        expect(find).toHaveBeenCalledTimes(1)
    })
    it('is the European area where the nearest recorded one does not hold the point', async () => {
        const find = vi.fn(async (_at: unknown, europeOnly: boolean) => europeOnly ? found('eu', eu) : found('main', near))
        expect((await blockFor([47.05, 12.35], find))?.info.name).toBe('Small')
    })
    it('is nothing where no area has sun data, or only one that does not hold the point', async () => {
        expect(await blockFor([47.05, 12.35], async () => null)).toBeNull()
        expect(await blockFor([47.05, 12.35], async () => found('eu', eu, null))).toBeNull()
        expect(await blockFor([47.05, 13], async () => found('eu', eu))).toBeNull()
    })
})

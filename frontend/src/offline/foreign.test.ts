import {beforeEach, describe, expect, it, vi} from 'vitest'

const url = (v: string, file: string) => `https://t/v/${v}/${file}.pmtiles`

describe('tiles served from another map version', () => {
    beforeEach(() => vi.resetModules())
    it('is noted only for the archives that carry section ids, and only for another version', async () => {
        const {foreignSections, noteTileFrom} = await import('./foreign')
        for (const file of ['tracks', 'basemap', 'surface']) noteTileFrom(url('2', file), url('1', file))
        noteTileFrom(url('2', 'segments'), url('2', 'segments'))
        expect(foreignSections()).toBe(false)
    })
    it.each(['segments', 'europe'])('stays noted once a %s tile came from another version, and tells subscribers', async file => {
        const {foreignSections, noteTileFrom, subscribeForeign} = await import('./foreign')
        const told = vi.fn()
        const stop = subscribeForeign(told)
        noteTileFrom(url('2', file), url('1', file))
        noteTileFrom(url('2', file), url('2', file))
        noteTileFrom(url('2', file), url('0', file))
        expect(foreignSections()).toBe(true)
        expect(told).toHaveBeenCalledTimes(1)
        stop()
    })
})

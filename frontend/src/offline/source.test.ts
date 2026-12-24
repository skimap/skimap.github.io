import {afterEach, describe, expect, it, vi} from 'vitest'
import {readers, WholeSource} from './source'

const U = 'https://t/a.pmtiles'
/** A server that hands out these many bytes, one entry per request. */
const serve = (...sizes: number[]) => {
    const asked: (string | undefined)[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
        asked.push(init.cache)
        const n = sizes[asked.length - 1]
        return new Response(new Uint8Array(n), {status: 206, headers: {'content-length': '10615', etag: '"e"'}})
    }))
    return asked
}
afterEach(() => vi.unstubAllGlobals())

describe('WholeSource', () => {
    it('takes a whole answer as it is', async () => {
        const asked = serve(10615)
        expect((await new WholeSource(U).getBytes(12641, 10615)).data.byteLength).toBe(10615)
        expect(asked).toEqual([undefined])
    })
    it('asks again, past the browser\'s cache, when the cache cut the answer short, and uses the cache again after', async () => {
        const asked = serve(3743, 10615, 10615), s = new WholeSource(U)
        expect((await s.getBytes(12641, 10615)).data.byteLength).toBe(10615)
        await s.getBytes(40000, 10615)
        expect(asked).toEqual([undefined, 'reload', undefined])
    })
    it('fails when it is short again: half a tile is no tile', async () => {
        serve(3743, 3743)
        await expect(new WholeSource(U).getBytes(12641, 10615)).rejects.toThrow('cut short')
    })
    it('lets the first request of a small archive be shorter than asked', async () => {
        const asked = serve(900)
        expect((await new WholeSource(U).getBytes(0, 16384)).data.byteLength).toBe(900)
        expect(asked).toHaveLength(1)
    })
})

describe('readers', () => {
    it('gives every archive one reader, and a fresh one after it was dropped', () => {
        const r = readers(), a = r.get(U)
        expect(a?.source).toBeInstanceOf(WholeSource)
        expect(r.get(U)).toBe(a)
        r.delete(U)
        expect(r.get(U)).not.toBe(a)
    })
})

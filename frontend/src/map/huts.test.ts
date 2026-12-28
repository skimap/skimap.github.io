import {describe, expect, it, vi} from 'vitest'
import {hutAt, hutFeatures, hutLayer, loadHuts, parseHuts, pickHut, storedHuts, hutsValue, type Hut} from './huts'
import {buildStyle} from './style'
import type {Manifest} from './manifest'

const ALM: Hut = {at: [47.2, 12.68], kind: 'r', name: 'Alm'}, WC: Hut = {at: [47.21, 12.69], kind: 't', name: null}
const JSON_FILE = {format: 1, huts: [[47.2, 12.68, 'r', 'Alm'], [47.21, 12.69, 't']]}

describe('parseHuts', () => {
    it('reads the places, with or without a name', () => expect(parseHuts(JSON_FILE)).toEqual([ALM, WC]))
    it('leaves out what it does not know', () => {
        expect(parseHuts({format: 1, huts: [[47, 12, 'x'], ['47', 12, 'r'], null, [47, 12, 'b', 5]]})).toEqual([{at: [47, 12], kind: 'b', name: null}])
    })
    it('refuses another format', () => {
        for (const bad of [null, {}, {format: 2, huts: []}, {format: 1}]) expect(() => parseHuts(bad)).toThrow()
    })
})

describe('loadHuts', () => {
    const answer = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)))
    it('fetches once, and again after a failure', async () => {
        const fetchFn = vi.fn().mockImplementationOnce(() => Promise.reject(new Error('offline'))).mockImplementation(() => answer(JSON_FILE))
        await expect(loadHuts('https://t/a/huts.json', fetchFn)).rejects.toThrow('offline')
        expect(await loadHuts('https://t/a/huts.json', fetchFn)).toHaveLength(2)
        await loadHuts('https://t/a/huts.json', fetchFn)
        expect(fetchFn).toHaveBeenCalledTimes(2)
    })
})

describe('pickHut', () => {
    const drawn = hutFeatures([ALM, WC, {at: [47.2003, 12.68], kind: 'b', name: 'Bar'}]).features
    it('takes the nearest to the finger', () => {
        expect(pickHut(drawn, [47.20004, 12.68])).toEqual(ALM)
        expect(pickHut(drawn, [47.20029, 12.68])?.name).toBe('Bar')
        expect(pickHut(drawn, [47.2099, 12.69])).toEqual(WC)
    })
    it('is nothing where nothing is drawn', () => expect(pickHut([], [47, 12])).toBeNull())
})

describe('hutAt', () => {
    it('knows a tapped place again, and no point beside it', () => {
        expect(hutAt([ALM, WC], [47.20001, 12.67998])).toBe(ALM)
        expect(hutAt([ALM, WC], [47.2002, 12.68])).toBeUndefined()
    })
})

describe('the switch', () => {
    it('is on until it is switched off', () => {
        expect(storedHuts(null)).toBe(true)
        expect(storedHuts(hutsValue(false))).toBe(false)
        expect(storedHuts(hutsValue(true))).toBe(true)
    })
})

describe('in the style', () => {
    const m = {version: 'v', tracks: 'v/t.pmtiles', descents: 'v/d.json', europe: 'v/e.pmtiles', heat: 'v/h.pmtiles', glyphs: 'g', sprite: 's', built: ''} as Manifest
    const ids = (s: ReturnType<typeof buildStyle>) => s.layers.map(l => l.id)
    it('has no layer on a map without the list', () => expect(ids(buildStyle(m, 'piste', 'hu'))).not.toContain('huts'))
    it('lies under the slope names, which win a place where both want it, in every view', () => {
        for (const layer of ['piste', 'heat'] as const) {
            const all = ids(buildStyle({...m, huts: 'v/huts.json'}, layer, 'hu'))
            expect(all.indexOf('huts')).toBeGreaterThan(all.indexOf('pieces-piste'))
            expect(all.indexOf('huts')).toBeLessThan(all.indexOf('run-names'))
        }
    })
    it("covers the basemap's sign of the same place, which the switch hides too", () => {
        const style = (huts: boolean) => buildStyle({...m, huts: 'v/huts.json', basemap: 'v/b.pmtiles'}, 'piste', 'hu', null, null, null, [], [], false, undefined, [], false, null, true, huts)
        const all = ids(style(true))
        expect(all.indexOf('pois-huts')).toBeGreaterThan(all.indexOf('pois'))
        expect(all.indexOf('pois-huts')).toBeLessThan(all.indexOf('huts'))
        const seen = (huts: boolean, id: string) => style(huts).layers.find(l => l.id === id)?.layout?.visibility
        expect([seen(true, 'pois-huts'), seen(false, 'pois-huts'), seen(false, 'pois')]).toEqual(['visible', 'none', undefined])
    })
    it('is hidden when switched off', () => {
        expect(hutLayer(false, true).layout?.visibility).toBe('none')
        expect(hutLayer(true, true).layout?.visibility).toBe('visible')
    })
})

describe('hours, website and phone', () => {
    const rows = (info: unknown) => parseHuts({format: 1, huts: [[47, 12, 'r', '', info]]})
    it('are read where they can be used', () => {
        expect(rows({h: 'Mo 10:00-12:00', w: 'https://a.example/', p: '+43 1'})).toEqual([{at: [47, 12], kind: 'r', name: null, h: 'Mo 10:00-12:00', w: 'https://a.example/', p: '+43 1'}])
        expect(rows({w: 'javascript:alert(1)', p: 'x', h: 3})).toEqual([{at: [47, 12], kind: 'r', name: null}])
    })
    it('come back with a tapped place', () => {
        const all = rows({h: 'Mo 10:00-12:00', p: '+43 1'})
        expect(pickHut(hutFeatures(all).features, [47, 12])).toEqual(all[0])
    })
})

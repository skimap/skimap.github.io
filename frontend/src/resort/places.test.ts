import {describe, expect, it, vi} from 'vitest'
import {TILES_BASE} from '../map/manifest'
import {estimateOf, loadPlace, parseCard, placeName} from './places'

const RUN = {name: '5 · Tal', signed: 1, len: 1500, drop: 400, avg: 27, max: 40, at: 'r1', c: [11, 47]}
const CARD = {format: 1, id: 'v', box: [10.9, 46.9, 11.1, 47.1], runs: [RUN, {...RUN, name: null, signed: null, max: null, at: 'r2'}]}
const ROWS = {areas: [
    {id: 'v', name: 'Vogel', lat: 46.2, lon: 13.8, country: 'SI', slug: 'vogel', card: 'abc'},
    {id: 'l', name: null, unnamed: true, near: 'Lipka', lat: 53, lon: 17, slug: 'terep-lipka', card: 'def'},
    {id: 'n', name: 'No heights', lat: 50, lon: 17, slug: 'no-heights'},
    {id: 'f', name: 'Later', lat: 50, lon: 18, slug: 'later', card: 'fff'}]}
const t = (k: string) => ({'place.near': 'Ski area near {town}', 'offline.unnamed': 'Unnamed ski area'})[k] ?? k
const site = (over: Record<string, unknown> = {}) => vi.fn(async (url: string) => {
    const files: Record<string, unknown> = {'https://t/areas.json': ROWS, [`${TILES_BASE}/cards/eu/abc.json`]: CARD, [`${TILES_BASE}/cards/eu/def.json`]: CARD, ...over}
    return {ok: url in files, status: url in files ? 200 : 404, json: async () => files[url]}
}) as unknown as typeof fetch

describe('the page of an area nobody recorded', () => {
    it('is found by its id or its address, and says that it is estimated', async () => {
        const got = await loadPlace('https://t/areas.json', {slug: 'Vogel'}, site())
        expect(got).toMatchObject({id: 'v', slug: 'vogel', name: 'Vogel', country: 'SI', estimated: true, recordings: 0, marked: 2, box: CARD.box})
        expect(got!.runs.map(r => [r.name, r.signed, r.max])).toEqual([['5 · Tal', 1, 40], ['', null, null]])
        expect(await loadPlace('https://t/areas.json', {id: 'v'}, site())).toEqual(got)
    })
    it('is not there without a card or with one that cannot be read', async () => {
        expect(await loadPlace('https://t/areas.json', {id: 'n'}, site())).toBeNull()
        expect(await loadPlace('https://t/areas.json', {slug: 'elsewhere'}, site())).toBeNull()
        const area = {id: 'v', name: 'Vogel', lat: 1, lon: 1, country: null, slug: 'vogel'}
        for (const json of [null, {...CARD, format: 2}, {...CARD, box: [1]}, {...CARD, runs: []}, {...CARD, runs: [{...RUN, avg: 'x'}]}]) expect(parseCard(area, json)).toBeNull()
    })
    it('is read once, and again after a failure', async () => {
        await expect(loadPlace('https://t/areas.json', {id: 'f'}, site())).rejects.toThrow('404')
        const fetchFn = site({[`${TILES_BASE}/cards/eu/fff.json`]: CARD})
        const page = await loadPlace('https://t/areas.json', {id: 'f'}, fetchFn)
        expect(await loadPlace('https://t/areas.json', {slug: 'later'}, fetchFn)).toBe(page)
        expect(fetchFn).toHaveBeenCalledTimes(1)
    })
    it('opens the card of a run as a tap on its line does', async () => {
        const [run, bare] = parseCard({id: 'v', name: 'Vogel', lat: 1, lon: 1, country: null, slug: 'vogel'}, CARD)!.runs
        expect(estimateOf(run)).toEqual({id: 'r1', name: '5 · Tal', diff: 'intermediate', avg: 27, max: 40, len: 1500, drop: 400})
        expect(estimateOf(bare)).toMatchObject({name: null, diff: null, max: 27})
    })
})

describe('placeName', () => {
    it('is the name, else the town beside it', async () => {
        const lipka = await loadPlace('https://t/areas.json', {slug: 'terep-lipka'}, site())
        expect(placeName(lipka!, t)).toBe('Ski area near Lipka')
        expect(placeName({name: 'Vogel', near: 'Bohinj'}, t)).toBe('Vogel')
        expect(placeName({name: ''}, t)).toBe('Unnamed ski area')
    })
})

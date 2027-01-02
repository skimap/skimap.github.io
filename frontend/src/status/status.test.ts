import {beforeEach, describe, expect, it, vi} from 'vitest'
import {ageOf, closedIds, hoursToday, loadStatus, openLines, parseReport, parseTies, REUSE_MS, type ResortStatus, stateOf, type StatusDeps} from './status'
import {listTitle, reportedLine, resortLine, slopeLine} from './words'
import {STRINGS, type StringKey} from '../i18n'

const AT = '2026-12-28T13:41:58.824789+01:00'
const now = (s: string) => new Date(s)
const NOON = now('2026-12-28T15:00:00+01:00')

const answer = (over = {}) => ({open: 'open', at: AT, lifts: [15, 23], slopes: [13, 33], credit: ['https://a.example/', 'javascript:alert(1)'],
    l: [['Sommerbergbahn', 'gondola', 'o'], ['Lärmstange', 'chairlift', 'c'], ['Übungslift', 'drag_lift', 'c'], ['Übungslift', 'drag_lift', 'o'], ['Kaserer', 'drag_lift', 'p']],
    r: [['1', 'easy', 'o'], ['2', 'difficult', 'c'], ['3', 'easy', 'u']], ...over})
const TIES = {format: 1, resorts: [{key: 'at/hintertux', name: 'Hintertux', site: 'https://resort.example/',
    lifts: {'Sommerbergbahn': ['aaaaaaaaa1'], 'Lärmstange': ['aaaaaaaaa2'], 'Übungslift': ['aaaaaaaaa3'], 'Kaserer': ['aaaaaaaaa4']},
    slopes: {1: ['bbbbbbbbb1', 'shared0000'], 2: ['bbbbbbbbb2', 'shared0000'], 3: ['bbbbbbbbb3']}, hours: {Sommerbergbahn: ['2026-12-05', '2027-04-11', '08:15', '16:30']}}]}
const known = (over = {}, ties: object = TIES): ResortStatus => ({ties: parseTies(ties)[0], report: parseReport(answer(over))!})

describe('how old a report is', () => {
    it.each([
        ['2026-12-28T13:50:00+01:00', 'today'], ['2026-12-28T23:59:00+01:00', 'today'], ['2026-12-29T00:01:00+01:00', 'yesterday'],
        ['2026-12-30T08:00:00+01:00', 'older'], ['2027-01-04T08:00:00+01:00', 'older'], ['2027-01-05T08:00:00+01:00', undefined],
        // the days are the resort's: on a phone in New York it is still the 28th, at the resort the 29th
        ['2026-12-28T19:00:00-05:00', 'yesterday'], ['2026-12-28T17:00:00-05:00', 'today'],
        ['2026-12-28T12:00:00+01:00', 'today'], // the phone's clock is behind
    ])('at %s', (at, age) => expect(ageOf(AT, now(at))?.age).toBe(age))
    it('is not known without a readable time', () => {
        for (const at of ['', 'yesterday', '2026-12-28', '2026-12-28T13:41:58']) expect(ageOf(at, NOON)).toBeNull()
    })
})

describe('the closed lines', () => {
    it('are those whose every report today says closed or being prepared', () =>
        expect(closedIds([known()], NOON)).toEqual(['aaaaaaaaa2', 'aaaaaaaaa4', 'bbbbbbbbb2']))
    it('are none with a report of yesterday', () => expect(closedIds([known()], now('2026-12-29T08:00:00+01:00'))).toEqual([]))
    it('are none by a report from before the lifts start', () => {
        expect(closedIds([known({at: '2026-12-28T08:20:00+01:00'})], NOON)).toEqual([])
        expect(closedIds([known({at: '2026-12-28T09:40:00+01:00'})], NOON)).toHaveLength(3)
    })
    it('are none at a resort that is closed altogether, or does not report', () => {
        expect(closedIds([known({open: 'closed'})], NOON)).toEqual([])
        expect(closedIds([known({open: null})], NOON)).toEqual([])
    })
    it('leaves a line that another resort reports open', () => {
        const other = known({l: [['Bahn 7', 'gondola', 'o']], r: []}, {format: 1, resorts: [{key: 'at/x', lifts: {'Bahn 7': ['aaaaaaaaa2']}, slopes: {}, hours: {}}]})
        expect(closedIds([known(), other], NOON)).toEqual(['aaaaaaaaa4', 'bbbbbbbbb2'])
    })
    it('the open ones come from the same reports only', () => {
        expect([...openLines([known()], NOON)].sort()).toEqual(['aaaaaaaaa1', 'aaaaaaaaa3', 'bbbbbbbbb1', 'shared0000'])
        expect(openLines([known()], now('2026-12-29T08:00:00+01:00')).size).toBe(0)
        expect(openLines([known({open: 'closed'})], NOON).size).toBe(0)
    })
    it('does not trip over a lift with an odd name', () =>
        expect(closedIds([known({l: [['constructor', 'gondola', 'c'], ['__proto__', 'gondola', 'c']], r: []})], NOON)).toEqual([]))
})

describe('the state of a slope', () => {
    const at = (...ids: string[]) => stateOf(ids, [known()], NOON)?.state
    it('is found by the whole id', () => expect(at('bbbbbbbbb2' + 'f'.repeat(30))).toBe('c'))
    it('is unknown where nobody reports, the report does not know, or two reports differ', () => {
        expect([at('cccccccccc'), at('bbbbbbbbb3'), at('shared0000'), at('bbbbbbbbb1', 'bbbbbbbbb2'), at('aaaaaaaaa3'), at()]).toEqual(Array(6).fill(undefined))
    })
    it('is what is reported otherwise', () => expect([at('bbbbbbbbb1'), at('aaaaaaaaa4'), at('aaaaaaaaa4', 'bbbbbbbbb2')]).toEqual(['o', 'p', 'c']))
})

describe('the words', () => {
    const en = (k: StringKey) => STRINGS.en[k], hu = (k: StringKey) => STRINGS.hu[k]
    const at = (over: object, when: string) => [resortLine(known(over).report, now(when), en, 'en'), resortLine(known(over).report, now(when), hu, 'hu')]
    it('say when it was reported', () => {
        expect(at({}, '2026-12-28T15:00:00+01:00')).toEqual(['Open, as\u00a0of\u00a013:41', 'Nyitva (ma\u00a013:41\u2011kor)'])
        expect(at({}, '2026-12-29T08:00:00+01:00')).toEqual(['Yesterday at 13:41: open', 'Tegnap 13:41\u2011kor: nyitva'])
        expect(at({}, '2026-12-30T08:00:00+01:00')).toEqual(['28 December at 13:41: open', 'December 28. 13:41\u2011kor: nyitva'])
        expect(at({}, '2027-01-20T08:00:00+01:00')).toEqual([null, null])
    })
    it('say so once for all the signs', () => {
        const line = (when: string) => reportedLine(AT, now(when), en, 'en')
        expect(['2026-12-28T15:00:00+01:00', '2026-12-29T15:00:00+01:00', '2026-12-30T15:00:00+01:00', '2027-01-20T08:00:00+01:00'].map(line))
            .toEqual(['Reported today at 13:41.', 'Reported yesterday at 13:41.', 'Reported on 28 December at 13:41.', null])
    })
    it('say that a resort is closed', () => {
        expect(at({open: 'closed'}, '2026-12-29T15:00:00+01:00')).toEqual(['Yesterday at 13:41: closed', 'Tegnap 13:41\u2011kor: zárva'])
        expect(at({open: null}, '2026-12-28T15:00:00+01:00')).toEqual([null, null])
    })
    it('head the list with the day when that is not today', () => {
        const title = (when: string) => listTitle('Lifts', AT, now(when), en, 'en')
        expect([title('2026-12-28T15:00:00+01:00'), title('2026-12-29T15:00:00+01:00'), title('2026-12-30T15:00:00+01:00')])
            .toEqual(['Lifts', 'Lifts, yesterday at 13:41', 'Lifts, 28 December at 13:41'])
    })
    it('are there for one slope', () => expect(slopeLine({state: 'p', at: AT}, NOON, hu, 'hu')).toBe('Előkészítés alatt (ma\u00a013:41\u2011kor)'))
})

it('gives the hours of a lift only within its season', () => {
    const h = known().ties.hours.Sommerbergbahn
    expect(hoursToday(h, AT, NOON)).toBe('08:15–16:30')
    expect(hoursToday(h, AT, now('2027-05-01T10:00:00+02:00'))).toBeNull()
    expect(hoursToday(undefined, AT, NOON)).toBeNull()
})

it('takes only what it can read from the server', () => {
    expect(parseReport(null)).toBeNull()
    expect(parseReport({open: 'open'})).toBeNull()
    expect(parseReport({open: 'maybe', at: AT, lifts: [1], slopes: [0, 0], l: [['', 'x', 'o'], ['A', 'x', '?'], 7], credit: 'x'}))
        .toEqual({open: null, at: AT, lifts: null, slopes: null, l: [{name: 'A', kind: 'x', state: 'u'}], r: [], credit: []})
    expect(known().report.credit).toEqual(['https://a.example/'])
    expect(parseTies({format: 2, resorts: TIES.resorts})).toEqual([])
})

describe('asking', () => {
    let t: number, online: boolean, asked: string[], n = 0, area: string
    const kept = new Map<string, string>()
    const storage = {get length() { return kept.size }, key: (i: number) => [...kept.keys()][i] ?? null, getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k)} as Storage
    let live: () => Response
    const deps = (): StatusDeps => ({storage, now: () => t, live: 'https://live', areasUrl: `https://tiles/${area}/areas.json`, fetch: vi.fn(async (url: string) => {
        asked.push(url)
        if (!online) throw new TypeError('offline')
        if (url.endsWith('areas.json')) return Response.json({areas: [{id: area, name: 'A', lat: 47, lon: 11, status: `h${area}`}, {id: 'none', name: 'B', lat: 47, lon: 11}]})
        return url.startsWith('https://live') ? live() : Response.json(TIES)
    }) as unknown as typeof fetch})
    beforeEach(() => { t = NOON.getTime(); online = true; asked = []; kept.clear(); area = `a${n++}`; live = () => Response.json(answer()) })

    it('asks the server for each resort of the area, and not again for ten minutes', async () => {
        const got = await loadStatus(area, deps())
        expect(got).toEqual([known()])
        expect(asked[asked.length - 1]).toBe('https://live/status?resort=at%2Fhintertux')
        asked = []
        t += REUSE_MS - 1
        expect(await loadStatus(area, deps())).toEqual(got)
        expect(asked).toEqual([])
        t += 1
        await loadStatus(area, deps())
        expect(asked).toEqual(['https://live/status?resort=at%2Fhintertux'])
    })
    it('gives the last answer without a network, however old', async () => {
        const got = await loadStatus(area, deps())
        online = false
        t += 3 * 86_400_000
        expect(await loadStatus(area, deps())).toEqual(got)
    })
    it('has nothing where nobody reports, nor with a server from before this', async () => {
        expect(await loadStatus('none', deps())).toEqual([])
        live = () => Response.json({error: 'not_found'}, {status: 404})
        expect(await loadStatus(area, deps())).toEqual([])
        expect(kept.size).toBe(0)
    })
    it('keeps only the last areas', async () => {
        for (let i = 0; i < 20; i++) kept.set(`skimap.status:old${i}`, `{"t":${i},"resorts":[]}`)
        await loadStatus(area, deps())
        expect(kept.size).toBe(12)
        expect(kept.has(`skimap.status:${area}`)).toBe(true)
        expect(kept.has('skimap.status:old0')).toBe(false)
    })
})

import {describe, expect, it} from 'vitest'
import {ATTRIBUTION} from '../map/style'
import {missingTexts, pictureBox, sizeFor} from './missingPicture'
import type {MissingRun, Resort, ResortRun} from './resorts'

const run = {name: '1', signed: 0, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: 's', c: [14.9, 47.7]} as ResortRun
const gone = (n: number, over: Partial<MissingRun> = {}): MissingRun[] => Array.from({length: n}, (_, i) => ({name: `${i + 1}a · Hang`, signed: 1, c: [14.9, 47.7], ...over}))
const area = (missing: MissingRun[], over: Partial<Resort> = {}): Resort => ({id: 'h', slug: 'hochkar', name: 'Hochkar', box: [14.8, 47.6, 15, 47.8],
    recordings: 114, marked: 17 + missing.length, runs: Array.from({length: 17}, () => run), missing, ...over})

describe('missingTexts', () => {
    it('says how many are missing, of how many, and which', () => {
        const x = missingTexts(area(gone(3)), 'hu')
        expect([x.area, x.title, x.have]).toEqual(['Hochkar', '3 pálya még hiányzik', '20 jelölt pályából 17 már megvan, 114 felvételből'])
        expect(x.names.map(n => n.text)).toEqual(['1a · Hang', '2a · Hang', '3a · Hang'])
        expect(x.ask).toBe('Síeltél itt, és felvetted a napot? Add hozzá!')
        expect(x.site).toBe('siterkep.hu/t/hochkar')
    })
    it('counts a run recorded under another name as known', () => {
        expect(missingTexts(area(gone(3), {marked: 22, beside: [0, 1]}), 'hu').have).toBe('22 jelölt pályából 19 már megvan, 114 felvételből')
    })
    it('has room for ten names and counts the rest', () => {
        const x = missingTexts(area(gone(12)), 'en')
        expect(x.names).toHaveLength(10)
        expect(x.names[9]).toEqual({text: 'and 3 more', signed: undefined})
        expect(missingTexts(area(gone(10)), 'en').names[9].text).toBe('10a · Hang')
    })
    it('uses the first of the names of an area, and words for a bare number', () => {
        const x = missingTexts(area(gone(1, {name: '4b'}), {name: 'Val Gardena, Gröden', recordings: 1}), 'hu')
        expect([x.area, x.title, x.names[0].text]).toEqual(['Val Gardena', '1 pálya még hiányzik', '4b pálya'])
        expect(x.have).toBe('18 jelölt pályából 17 már megvan, 1 felvételből')
    })
    it('names everybody the map is made of', () => {
        const map = [ATTRIBUTION.basemap, ATTRIBUTION.hillshade, ATTRIBUTION.europe].join(' ')
        for (const who of ['OpenStreetMap', 'Protomaps', 'OpenSkiData', 'Skimap.org', 'Who’s On First', 'Mapterhorn', 'Copernicus', 'DLR', 'Airbus']) {
            expect(map).toContain(who)
            expect(missingTexts(area(gone(1)), 'hu').credits).toContain(who)
        }
    })
})

describe('sizeFor', () => {
    it('keeps the size where there is room, and makes the text smaller where there is not: half an address leads nowhere', () => {
        expect(sizeFor(900, 968, 34)).toBe(34)
        expect(sizeFor(1200, 968, 34)).toBe(27)
    })
})

describe('pictureBox', () => {
    it('holds the recorded runs and the missing ones', () => {
        const [w, s, e, n] = pictureBox(area([{name: 'x', signed: 0, c: [15.2, 47.5]}]))
        expect([s, e]).toEqual([47.5, 15.2])
        // the page's box is 500 m wider than its runs: most of that is taken off, to see them bigger
        expect((w - 14.8) * 111320 * Math.cos(47.7 * Math.PI / 180)).toBeCloseTo(300, 0)
        expect((47.8 - n) * 111320).toBeCloseTo(300, 0)
    })
})

import {afterEach, describe, expect, it, vi} from 'vitest'
import {STRINGS} from '../i18n'
import {ATTRIBUTION} from '../map/style'
import {pictureTexts, sharePicture} from './areasPicture'
import type {MyArea} from './myAreas'

const area = (name: string, days = 2): MyArea => ({name, days, km: 41.2, at: [47, 14], first: '2025-01-03'});
const texts = (areas: MyArea[], lang: 'hu' | 'en' = 'hu') => pictureTexts({areas, days: 23, km: 611.7, unnamed: 1}, lang);

afterEach(() => vi.unstubAllGlobals());

describe('pictureTexts', () => {
    it('has the totals and the names', () => {
        const x = texts([area('Hochkar', 9), area('Val Gardena, Gröden, Gherdëina')]);
        expect(x.title).toBe('A síterepeim');
        expect(x.totals).toEqual([['2', 'síterep'], ['23', 'síelős nap'], ['612', 'km']]);
        expect(x.names).toEqual(['Hochkar', 'Val Gardena']);
        expect(x.site).toBe('siterkep.hu');
    });
    it('has room for twelve names and counts the rest', () => {
        const x = texts(Array.from({length: 15}, (_, i) => area(`T${i}`)));
        // twelve places in the picture: the last one says how many are left out
        expect(x.names).toHaveLength(12);
        expect(x.names.slice(-2)).toEqual(['T10', 'és még 4']);
        expect(texts(Array.from({length: 12}, (_, i) => area(`T${i}`))).names[11]).toBe('T11');
    });
    it('holds no date: neither of the days nor of the winters', () => {
        for (const lang of ['hu', 'en'] as const) expect(JSON.stringify(texts([area('Hochkar')], lang))).not.toMatch(/20\d\d|\d\d?[./-]\d\d/);
    });
    it('names everybody the map is made of', () => {
        const map = [ATTRIBUTION.basemap, ATTRIBUTION.hillshade, ATTRIBUTION.europe].join(' ');
        for (const who of ['OpenStreetMap', 'Protomaps', 'OpenSkiData', 'Skimap.org', 'Who’s On First', 'Mapterhorn', 'Copernicus', 'DLR', 'Airbus']) {
            expect(map).toContain(who);
            expect(texts([area('a')]).credits.join(' ')).toContain(who);
        }
    });
    it('is written in both languages', () => {
        expect(texts([area('a')], 'en').totals).toEqual([['1', 'ski area'], ['23', 'ski days'], ['612', 'km']]);
        expect(STRINGS.hu['areas.title']).toBe('Síterepeim');
    });
});

describe('sharePicture', () => {
    const blob = new Blob(['x'], {type: 'image/png'});
    it('hands the picture to the phone, and only the picture', async () => {
        const share = vi.fn(async (_: ShareData) => {});
        vi.stubGlobal('navigator', {share, canShare: () => true});
        expect(await sharePicture(blob, 'siterepeim.png', vi.fn())).toBe('shared');
        expect(Object.keys(share.mock.calls[0][0])).toEqual(['files']);
        expect(share.mock.calls[0][0].files![0].name).toBe('siterepeim.png');
    });
    it('is quiet when the person closes the share window', async () => {
        const save = vi.fn();
        vi.stubGlobal('navigator', {canShare: () => true, share: async () => { throw new DOMException('x', 'AbortError') }});
        expect(await sharePicture(blob, 'a.png', save)).toBe('cancelled');
        expect(save).not.toHaveBeenCalled();
    });
    it('saves a file where pictures cannot be shared, or sharing fails', async () => {
        const save = vi.fn();
        vi.stubGlobal('navigator', {});
        expect(await sharePicture(blob, 'a.png', save)).toBe('saved');
        vi.stubGlobal('navigator', {canShare: () => true, share: async () => { throw new DOMException('x', 'NotAllowedError') }});
        expect(await sharePicture(blob, 'a.png', save)).toBe('saved');
        expect(save).toHaveBeenCalledTimes(2);
    });
});

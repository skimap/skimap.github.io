import {describe, expect, it} from 'vitest'
import {format, STRINGS} from './i18n'

describe('format', () => {
    it('fills placeholders', () => expect(format('Segment {k} of {n}', {k: 3, n: 6})).toBe('Segment 3 of 6'));
    it('fills a repeated placeholder and leaves unknown ones', () => {
        expect(format('{a}{a} {b}', {a: 1})).toBe('11 {b}');
    });
});

describe('STRINGS', () => {
    it('has every key in both languages', () => {
        expect(Object.keys(STRINGS.hu).sort()).toEqual(Object.keys(STRINGS.en).sort());
    });
    it('uses the same placeholders in both languages', () => {
        const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        for (const k of Object.keys(STRINGS.en) as (keyof typeof STRINGS.en)[]) {
            expect(holes(STRINGS.hu[k]), k).toEqual(holes(STRINGS.en[k]));
        }
    });
    it('has the segment sheet strings', () => {
        expect(STRINGS.en['seg.of']).toBe('Segment {k} of {n}');
        expect(STRINGS.hu['seg.of']).toBe('{k}. szakasz / {n}');
        expect(STRINGS.en['legend.tapSegment']).toBe('Tap a segment for its numbers');
    });
});

describe('unused strings', () => {
    it('has no bare share key', () => {
        expect('share' in STRINGS.hu).toBe(false);
        expect('share' in STRINGS.en).toBe(false);
    });
});

import {describe, expect, it} from 'vitest'
import {fold} from './fold'

const BAR = {bottom: 64, height: 52, side: 8};
const shift = (s: {transform: string}) => parseFloat(/translateY\((.*?)px/.exec(s.transform)![1]);
const scale = (s: {transform: string}) => parseFloat(/scale.\((.*?)\)/.exec(s.transform)![1]);
/** The black shape's edges above the bottom of the screen. */
const edges = (f: ReturnType<typeof fold>, y: number) => ({top: -shift(f.top(y)) + 26, low: 0 - shift(f.low(y)) + 0, midTop: -shift(f.mid(y)) + 100 * scale(f.mid(y)), midLow: -shift(f.mid(y))});

describe('a card that folds into its bar', () => {
    const f = fold(690, 375, 196, BAR);
    it('is the card as long as its small size shows', () => {
        expect(f.card(494)).toEqual({transform: 'translateY(494px)', opacity: '1'});
        expect(f.black(494).opacity).toBe('0');
        expect(edges(f, 494)).toMatchObject({top: 196, low: 0});
        expect(f.bar(494)).toBe(0);
        expect(f.bar(0)).toBe(0);
    });
    it('ends exactly where the bar lies', () => {
        expect(f.end).toBe(690 - 116);
        expect(edges(f, f.end)).toMatchObject({top: 116, low: 64});
        expect(scale(f.black(f.end)) * 375).toBeCloseTo(375 - 16);
        expect([f.black(f.end).opacity, f.face(f.end).opacity, f.card(f.end).opacity]).toEqual(['1', '1', '0']);
        expect(-shift(f.face(f.end))).toBe(64);
    });
    it('follows the finger on the way, and its lower edge leaves the screen\'s', () => {
        const y = (494 + f.end) / 2;
        expect(shift(f.card(y))).toBe(y);
        expect(edges(f, y)).toMatchObject({top: 690 - y, low: expect.closeTo(64 * .2 / .7)});
        expect(f.bar(y)).toBe(.5);
    });
    it('has nothing of the card beside the black', () => {
        for (let y = 494; y < f.end; y += 3) if (edges(f, y).low > 6) expect(Number(f.card(y).opacity)).toBeLessThan(.5);
        const covered = 494 + .3 * (f.end - 494);
        expect([f.black(covered).opacity, edges(f, covered).low]).toEqual(['1', 0]);
    });
    it('has no hole between its rounded ends', () => {
        for (let y = 400; y < f.end + 60; y += 7) {
            const e = edges(f, y);
            expect(e.midTop).toBeGreaterThanOrEqual(e.top - 26);
            expect(e.midLow).toBeLessThanOrEqual(e.low + 26);
            expect(e.midTop).toBeLessThanOrEqual(e.top);
        }
    });
    it('gives a little below the bar and keeps the bar\'s height', () => {
        const {top, low} = edges(f, f.end + 40);
        expect(top).toBeLessThan(116);
        expect(top).toBeGreaterThan(76);
        expect(top - low).toBeCloseTo(52);
    });
    it('still needs a pull when the bar lies higher than the small card', () => {
        const high = fold(690, 375, 196, {...BAR, bottom: 190});
        expect(high.end).toBe(494 + 70);
        expect(edges(high, high.end).top).toBe(242);
    });
});

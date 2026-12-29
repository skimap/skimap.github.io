import {describe, expect, it} from 'vitest'
import {fold} from './fold'

const BAR = {bottom: 64, height: 52, side: 8};
const shift = (s: {transform: string}) => parseFloat(/\((.*)px/.exec(s.transform)![1]);
/** Sides and bottom that are cut off. */
const cut = (s: {clipPath: string}) => s.clipPath === 'none' ? null : /inset\(0px (.*)px (.*)px round/.exec(s.clipPath)!.slice(1).map(Number);

describe('a card that folds into its bar', () => {
    const f = fold(690, 196, BAR);
    it('is the card as long as its small size shows', () => {
        expect(f.sheet(0)).toEqual({transform: 'translateY(0px)', clipPath: 'none'});
        expect(f.sheet(690 - 196)).toEqual({transform: 'translateY(494px)', clipPath: 'none'});
        expect(f.dark(494).opacity).toBe('0');
        expect(f.bar(494)).toBe(0);
    });
    it('ends exactly where the bar lies', () => {
        expect(f.end).toBe(690 - 116);
        expect(shift(f.sheet(f.end))).toBe(690 - 116);
        expect(cut(f.sheet(f.end))).toEqual([8, 690 - 52]);
        expect(f.dark(f.end).opacity).toBe('1');
        expect(f.text(f.end).opacity).toBe('1');
    });
    it('follows the finger on the way, with its lower edge leaving the screen\'s', () => {
        const y = (494 + f.end) / 2;
        expect(shift(f.sheet(y))).toBe(y);
        expect(cut(f.sheet(y))).toEqual([4, y + 32]);
        expect(f.bar(y)).toBe(.5);
    });
    it('gives a little below the bar and keeps the bar\'s height', () => {
        const s = f.sheet(f.end + 40), t = shift(s);
        expect(t).toBeGreaterThan(f.end);
        expect(t).toBeLessThan(f.end + 40);
        expect(690 - cut(s)![1]).toBe(52);
    });
    it('still needs a pull when the bar lies higher than the small card', () => {
        const high = fold(690, 196, {...BAR, bottom: 190});
        expect(high.end).toBe(494 + 70);
        expect(shift(high.sheet(high.end))).toBe(690 - 242);
    });
});

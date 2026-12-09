import {describe, expect, it} from 'vitest'
import {LAYER_LABELS, PISTE_LEGEND, PISTE_LIMITS, pisteColor, SUN_COLORS} from './legend'

describe('pisteColor', () => {
    const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
    it('uses the renderer limits', () => {
        expect(PISTE_LIMITS).toEqual([10, 18, 25, 30, 35, 40, 50]);
    });
    it.each([[0, 0], [9.9, 0], [10, 1], [21.4, 2], [25, 3], [38.9, 5], [45, 6], [52, 7]])('%s%% is class %s', (pct, cls) => {
        expect(pisteColor(pct)).toBe(colours[cls]);
    });
});

describe('sun layer', () => {
    it('uses the four spec colours', () => {
        expect(SUN_COLORS).toEqual({sun: '#f2a93b', dim: '#e8c98c', flat: '#9aa4b2', shade: '#2f5fa8'});
    });
    it('is labelled', () => {
        expect(LAYER_LABELS.sun).toBe('layer.sun');
    });
});

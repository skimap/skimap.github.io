import {describe, expect, it} from 'vitest'
import {pickArea, selectStyles} from './SkiAreaSelector'

const call = (key: 'option' | 'control' | 'input' | 'placeholder', state: object = {}) =>
    (selectStyles[key] as (b: object, s: object) => Record<string, any>)({}, state)

describe('selectStyles', () => {
    it('presses an option on tokens, never a library colour', () => {
        for (const state of [{}, {isSelected: true}, {isFocused: true}]) {
            const active = call('option', state)[':active'];
            expect(active.background).toMatch(/^var\(--/);
            expect(active.backgroundColor).toMatch(/^var\(--/);
        }
    });
    it('scales the text with --ts but never below 16 px', () => {
        const want = 'max(16px, calc(var(--ts) * 16px))';
        for (const k of ['option', 'control', 'input', 'placeholder'] as const) expect(call(k)['fontSize']).toBe(want);
    });
});

describe('pickArea', () => {
    it('passes the coordinates and the area name', () => {
        const calls: unknown[][] = [];
        pickArea({value: 'Kaprun', label: 'Kaprun', coords: [47.2, 12.7]}, (...a) => calls.push(a));
        expect(calls).toEqual([[[47.2, 12.7], 'Kaprun']]);
        pickArea(null, (...a) => calls.push(a));
        expect(calls).toHaveLength(1);
    });
});

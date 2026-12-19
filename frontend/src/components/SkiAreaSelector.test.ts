import {describe, expect, it} from 'vitest'
import {noOptionsText, pickArea, selectStyles} from './SkiAreaSelector'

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
    it('passes the id of a European area as a third argument', () => {
        const calls: unknown[][] = [];
        pickArea({value: 'eu:x', label: 'Alpe (AT)', coords: [47, 12], id: 'x'}, (...a) => calls.push(a));
        expect(calls).toEqual([[[47, 12], 'Alpe (AT)', 'x']]);
    });
});

describe('noOptions', () => {
    it('asks for a name when nothing is typed, else says no match', () => {
        const t = (k: string) => k;
        expect(noOptionsText('', t)).toBe('search.type');
        expect(noOptionsText('zzz', t)).toBe('search.none');
    });
});

import {describe, expect, it} from 'vitest'
import {diffGroup, pickEstimate} from './estimate'

const PROPS = {id: 'r1', name: 'Hahnenkamm', diff: 'advanced', area: 'a1', avg: 23.4, max: 41.2, len: 1234, drop: 310};

describe('pickEstimate', () => {
    it('reads the eu_runs properties of the topmost feature', () => {
        expect(pickEstimate([{properties: PROPS}, {properties: {...PROPS, id: 'r2'}}]))
            .toEqual({id: 'r1', name: 'Hahnenkamm', diff: 'advanced', avg: 23.4, max: 41.2, len: 1234, drop: 310});
    });
    it('knows a stretch that a recorded section covers', () => {
        expect(pickEstimate([{properties: {...PROPS, g: 12, seg: 'k-1'}}])).toMatchObject({id: 'r1', recorded: true});
    });
    it('keeps an unnamed run with no difficulty', () => {
        expect(pickEstimate([{properties: {...PROPS, name: undefined, diff: null}}])).toMatchObject({name: null, diff: null});
    });
    it('skips features with missing or non-finite numbers', () => {
        expect(pickEstimate([{properties: {...PROPS, avg: undefined}}])).toBeNull();
        expect(pickEstimate([{properties: {...PROPS, max: NaN}}])).toBeNull();
        expect(pickEstimate([{properties: {...PROPS, len: '12'}}])).toBeNull();
        expect(pickEstimate([{properties: null}])).toBeNull();
        expect(pickEstimate([])).toBeNull();
        expect(pickEstimate([{properties: {...PROPS, drop: Infinity}}, {properties: PROPS}])).toMatchObject({id: 'r1'});
    });
});

describe('diffGroup', () => {
    it('maps OpenSkiData difficulties to the legend groups', () => {
        expect(['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme', null, 'other'].map(diffGroup))
            .toEqual(['group.blue', 'group.blue', 'group.red', 'group.black', 'group.black', 'group.black', 'group.black', null, null]);
    });
});

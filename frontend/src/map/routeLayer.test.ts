import {describe, expect, it} from 'vitest'
import {gradeOf, routeFeatures, stepColor} from './routeLayer'
import {GRADE_COLORS} from './segments'
import type {RouteResult} from '../route/graph'

const step = (kind: 'lift' | 'ski' | 'walk', grade: number | null) =>
    ({kind, name: null, time: 60, grade, coords: [[12, 47], [12.001, 47.001]] as [number, number][], startOffset: 0, est: false, run: -1, runGrade: null});

describe('routeFeatures', () => {
    it('gives one line feature per step with kind and grade', () => {
        const r: RouteResult = {ok: true, total: 180, lifts: 1, steepest: 38, steepestEst: false,
            steps: [step('lift', null), step('ski', 20), step('ski', 38), step('walk', null)]};
        const fc = routeFeatures(r);
        expect(fc.features).toHaveLength(4);
        expect(fc.features.map(f => f.properties?.kind)).toEqual(['lift', 'ski', 'ski', 'walk']);
        expect(fc.features.map(f => f.properties?.grade)).toEqual([null, 0, 1, null]);
        expect(fc.features[1].geometry).toEqual({type: 'LineString', coordinates: [[12, 47], [12.001, 47.001]]});
    });
    it('is empty for a failure or null', () => {
        expect(routeFeatures(null).features).toEqual([]);
        expect(routeFeatures({ok: false, reason: 'no-route'}).features).toEqual([]);
    });
});

describe('gradeOf and stepColor', () => {
    it('uses the site limits: 25 blue, 40 red, above black', () => {
        expect([gradeOf(0), gradeOf(25), gradeOf(25.1), gradeOf(40), gradeOf(41)]).toEqual([0, 0, 1, 1, 2]);
    });
    it('colours a ski step by grade, grey when unknown', () => {
        expect(stepColor(step('ski', 30))).toBe(GRADE_COLORS[1]);
        expect(stepColor(step('ski', null))).toBe('#6b7280');
    });
});

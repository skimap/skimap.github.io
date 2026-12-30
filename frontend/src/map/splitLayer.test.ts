import {describe, expect, it} from 'vitest'
import type maplibregl from 'maplibre-gl'
import {setSplitLines, splitFeatures} from './splitLayer'
import type {RouteOk} from '../route/follow'

const way = (grade: number): RouteOk => ({ok: true, total: 60, lifts: 0, steepest: grade, steepestEst: false,
    steps: [{kind: 'ski', name: null, time: 60, grade, coords: [[12, 47], [12.001, 47]], startOffset: 0, est: false, run: -1, runGrade: null}]});

describe('splitFeatures', () => {
    it('puts the way that is looked at on top and lets the other one step back', () => {
        const look = (l: 'easy' | 'hard' | null) => splitFeatures({easy: way(20), hard: way(45), look: l}).features.map(f => [f.properties?.way, f.properties?.faint]);
        expect(look(null)).toEqual([['easy', false], ['hard', false]]);
        expect(look('easy')).toEqual([['hard', true], ['easy', false]]);
        expect(look('hard')).toEqual([['easy', true], ['hard', false]]);
        expect(splitFeatures({easy: null, hard: way(45), look: null}).features).toHaveLength(1);
        expect(splitFeatures(null).features).toEqual([]);
    });
});

describe('setSplitLines', () => {
    it('adds its layers once, under the flag and the dots, and hides them again', () => {
        const layers = ['meet-flag', 'live-circle'], shown: Record<string, string> = {}, data: unknown[] = [];
        let source = false;
        const map = {
            getSource: () => source ? {setData: (d: unknown) => { data.push(d) }} : undefined,
            addSource: () => { source = true },
            addLayer: (l: {id: string}) => { layers.push(l.id) },
            getLayer: (id: string) => layers.includes(id) ? {id} : undefined,
            moveLayer: (id: string) => { layers.push(...layers.splice(layers.indexOf(id), 1)) },
            setLayoutProperty: (id: string, _: string, v: string) => { shown[id] = v },
        } as unknown as maplibregl.Map;
        setSplitLines(map, null);
        expect(source).toBe(false);
        setSplitLines(map, {easy: way(20), hard: way(45), look: null});
        setSplitLines(map, {easy: way(20), hard: way(45), look: 'hard'});
        expect(layers).toEqual(['split-casing', 'split-ski', 'split-lift', 'split-walk', 'meet-flag', 'live-circle']);
        expect(new Set(Object.values(shown))).toEqual(new Set(['visible']));
        setSplitLines(map, null);
        expect(new Set(Object.values(shown))).toEqual(new Set(['none']));
        expect(data[2]).toEqual({type: 'FeatureCollection', features: []});
    });
});

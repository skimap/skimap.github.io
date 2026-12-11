import {describe, expect, it} from 'vitest'
import {pickEdge, sunFeatures} from './sunLayer'
import type {SunBlock} from '../sun/format'

function block(edges: {start: number; count: number}[], n: number): SunBlock {
    return {
        info: {} as SunBlock['info'],
        edges: edges.map((e, i) => ({id: i, name: null, ...e})),
        lon: Float64Array.from({length: n}, (_, i) => 10 + i / 100),
        lat: Float64Array.from({length: n}, (_, i) => 47 + i / 100),
        aspect: new Uint8Array(n), horizon: new Uint8Array(0),
    };
}

describe('sunFeatures', () => {
    it('merges runs of equal state and shares the boundary sample', () => {
        const fc = sunFeatures(block([{start: 0, count: 5}], 5), Uint8Array.from([0, 0, 3, 3, 3]));
        expect(fc.features.map(f => f.properties)).toEqual([{s: 0, e: 0}, {s: 3, e: 0}]);
        expect(fc.features[0].geometry.coordinates).toEqual([[10, 47], [10.01, 47.01], [10.02, 47.02]]);
        expect(fc.features[1].geometry.coordinates).toEqual([[10.02, 47.02], [10.03, 47.03], [10.04, 47.04]]);
    });
    it('never merges across edges', () => {
        const fc = sunFeatures(block([{start: 0, count: 3}, {start: 3, count: 3}], 6), new Uint8Array(6));
        expect(fc.features.map(f => f.properties.e)).toEqual([0, 1]);
        expect(fc.features[1].geometry.coordinates[0]).toEqual([10.03, 47.03]);
    });
    it('gives nothing for a one-sample edge and one piece for two samples', () => {
        expect(sunFeatures(block([{start: 0, count: 1}], 1), new Uint8Array(1)).features).toEqual([]);
        expect(sunFeatures(block([{start: 0, count: 2}], 2), Uint8Array.from([1, 2])).features).toHaveLength(1);
    });
    it('splits at every change of state', () => {
        const fc = sunFeatures(block([{start: 0, count: 4}], 4), Uint8Array.from([0, 1, 0, 0]));
        expect(fc.features.map(f => f.properties.s)).toEqual([0, 1, 0]);
    });
});

describe('pickEdge', () => {
    it('reads the edge index', () => {
        expect(pickEdge([])).toBeNull();
        expect(pickEdge([{properties: {e: 3}}])).toBe(3);
        expect(pickEdge([{properties: {e: '3'}}])).toBeNull();
        expect(pickEdge([{properties: null}])).toBeNull();
    });
});

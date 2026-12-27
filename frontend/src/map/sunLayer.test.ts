import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {lightSun, pickEdge, sunLines, type LightMap} from './sunLayer'
import {DIRS} from '../sun/light'
import {createSlotStore} from '../sun/slot'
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

describe('sunLines', () => {
    it('has every run whole, and every step between two samples with the id of its first', () => {
        const {runs, steps} = sunLines(block([{start: 0, count: 3}, {start: 3, count: 2}], 5));
        expect(runs.features.map(f => [f.properties.e, f.geometry.coordinates.length])).toEqual([[0, 3], [1, 2]]);
        expect(steps.features.map(f => [f.id, f.properties.e])).toEqual([[0, 0], [1, 0], [3, 1]]); // no step from run to run
        expect(steps.features[2].geometry.coordinates).toEqual([[10.03, 47.03], [10.04, 47.04]]);
    });
    it('gives nothing for a one-sample edge', () => {
        const {runs, steps} = sunLines(block([{start: 0, count: 1}], 1));
        expect([...runs.features, ...steps.features]).toEqual([]);
    });
});

describe('lightSun', () => {
    const YMD = '2026-01-15';
    const at = (minutes: number) => ({ymd: YMD, minutes});
    let frames: (() => void)[] = [];
    const frame = () => { const due = frames; frames = []; for (const f of due) f(); };
    beforeEach(() => {
        frames = [];
        vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
        vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
    });
    afterEach(() => vi.unstubAllGlobals());

    function setup(minutes: number) {
        const b = {...block([{start: 0, count: 3}], 3), horizon: new Uint8Array(3 * DIRS),
            info: {lat: 47.2, lon: 12.7, tz: 'Europe/Vienna'} as SunBlock['info']};
        b.horizon.fill(180, DIRS, 2 * DIRS); // sample 1 never sees the sun
        const setFeatureState = vi.fn();
        const removeFeatureState = vi.fn();
        const on: Record<string, () => void> = {};
        const map = {getSource: () => ({}), setFeatureState, removeFeatureState, on: (e: string, f: () => void) => { on[e] = f; }, off: () => {}} as unknown as LightMap;
        const slot = createSlotStore(at(minutes));
        return {end: lightSun(map, b, null, slot), slot, on, setFeatureState, removeFeatureState};
    }

    it('lights every step at once, then only those whose light changed, once per frame', () => {
        const {slot, setFeatureState} = setup(480);
        expect(setFeatureState.mock.calls.map(c => [c[0].id, c[1].lit])).toEqual([[0, expect.any(Number)], [1, 0]]);
        setFeatureState.mockClear();
        slot.set(at(600));
        slot.set(at(720));
        expect(frames).toHaveLength(1);
        frame();
        expect(setFeatureState.mock.calls).toEqual([[{source: 'sun-light', id: 0}, {lit: 1, tone: 0}]]);
        slot.set(at(721));
        frame();
        expect(setFeatureState).toHaveBeenCalledTimes(1);
    });
    it('lights everything again on a style built anew, and nothing after its end', () => {
        const {end, slot, on, setFeatureState, removeFeatureState} = setup(720);
        on['style.load']();
        expect(removeFeatureState).toHaveBeenCalledTimes(2);
        expect(setFeatureState).toHaveBeenCalledTimes(4);
        end();
        slot.set(at(480));
        expect(frames).toHaveLength(0);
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

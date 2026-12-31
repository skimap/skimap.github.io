import {describe, expect, it, vi} from 'vitest'
import {fitOptions, northUp, TURN_OPTIONS, turned, turningNorth} from './bearing'
import {projectFiles, readProjectFile} from '../testSupport'

function fakeMap(bearing: number) {
    const on = new Map<string, (e: {originalEvent?: unknown}) => void>();
    const map = {
        bearing,
        getBearing: () => map.bearing,
        easeTo: vi.fn(),
        on: (ev: string, f: (e: object) => void) => { on.set(ev, f); },
        off: (ev: string) => { on.delete(ev); },
        fire: (ev: string, e: {originalEvent?: unknown} = {}) => on.get(ev)?.(e),
        listening: () => on.size,
    };
    return map;
}

describe('turned', () => {
    it('is more than half a degree off north, either way', () => {
        expect(turned(0)).toBe(false);
        expect(turned(0.5)).toBe(false);
        expect(turned(-0.5)).toBe(false);
        expect(turned(0.6)).toBe(true);
        expect(turned(-30)).toBe(true);
    });
});

describe('the map options', () => {
    it('allow no tilt', () => {
        expect(TURN_OPTIONS).toEqual({maxPitch: 0, pitchWithRotate: false, touchPitch: false});
    });
    it('are what the map is made with, and nothing turns the rotation off', () => {
        const src = readProjectFile('src/components/MapView.tsx');
        expect(src).toContain('...TURN_OPTIONS');
        expect(src).not.toMatch(/disableRotation|dragRotate: false/);
    });
});

describe('fitOptions', () => {
    it('adds the bearing the map has now', () => {
        expect(fitOptions(fakeMap(42), {maxZoom: 15})).toEqual({maxZoom: 15, bearing: 42});
    });
    it('is used by every fit the map app makes (fitBounds alone would turn back to north)', () => {
        const calls = projectFiles('src')
            .filter(([p]) => !p.startsWith('src/studio/') && !/\.test\./.test(p))
            .flatMap(([p, text]) => [...text.matchAll(/\.fitBounds\([^;\n]*(\n[^;\n]*)?/g)].map(m => [p, m[0]]));
        expect(calls.map(c => c[0]).sort()).toEqual(['src/components/RouteSheet.tsx', 'src/components/SkiMap.tsx', 'src/components/useHomeMarker.ts', 'src/components/useMyAreas.ts', 'src/components/useSplit.ts', 'src/day/preview.ts', 'src/resort/useResort.ts']);
        for (const [, call] of calls) expect(call).toContain('fitOptions(map,');
    });
});

describe('northUp', () => {
    it('eases to north and is not taken for a move by the person', () => {
        const map = fakeMap(30);
        northUp(map as never, false);
        expect(map.easeTo).toHaveBeenCalledWith({bearing: 0, duration: 300}, {geolocateSource: true});
    });
    it('turns at once with reduced motion', () => {
        const map = fakeMap(30);
        northUp(map as never, true);
        expect(map.easeTo).toHaveBeenCalledWith({bearing: 0, duration: 0}, {geolocateSource: true});
    });
    it('is under way until the map faces north, even when a follow move cuts it short', () => {
        const map = fakeMap(30);
        northUp(map as never, false);
        map.bearing = 12;
        map.fire('moveend');
        map.fire('movestart'); // the follow: no originalEvent
        expect(turningNorth(map as never)).toBe(true);
        map.bearing = 0;
        map.fire('moveend');
        expect(turningNorth(map as never)).toBe(false);
        expect(map.listening()).toBe(0);
    });
    it('gives up when the person moves the map', () => {
        const map = fakeMap(30);
        northUp(map as never, false);
        map.fire('movestart', {originalEvent: {}});
        expect(turningNorth(map as never)).toBe(false);
        expect(map.listening()).toBe(0);
    });
});

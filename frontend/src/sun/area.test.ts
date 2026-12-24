import {describe, expect, it} from 'vitest'
import {blockWanted, pickArea} from './area'
import type {SunDirectory, SunResortInfo} from './format'

const at = (name: string, lat: number, lon: number, length = 100): SunResortInfo =>
    ({name, lat, lon, elev: 1500, tz: 'Europe/Vienna', trees: false, bbox: [lon, lat, lon, lat], spacing: 20,
        samples: length ? 10 : 0, offset: 0, length});
const dir = (...r: SunResortInfo[]): SunDirectory => ({resorts: r, blocksStart: 12});

// 0.1 degree of latitude is about 11 km
describe('pickArea', () => {
    const main = dir(at('Track resort', 47.0, 12.0));
    const eu = dir(at('Near EU', 47.05, 12.0), at('Far EU', 48.0, 12.0));
    const wide = (r: SunResortInfo, km: number): SunResortInfo => {
        const d = km / 111.2;
        return {...r, bbox: [r.lon - d, r.lat - d, r.lon + d, r.lat + d]};
    };
    it('takes the area whose slopes are there, not a recorded one further away', () => {
        // St. Anton is 25 km from Ischgl: it got Ischgl's sun, and its own slopes stayed without any
        expect(pickArea(main, eu, 47.05, 12.0)).toEqual({dir: 'eu', info: eu.resorts[0]});
        expect(pickArea(dir(wide(main.resorts[0], 3)), eu, 47.05, 12.0)?.dir).toBe('eu');
    });
    it('prefers the recorded area where both have slopes', () => {
        expect(pickArea(dir(wide(main.resorts[0], 8)), eu, 47.05, 12.0)?.dir).toBe('main');
    });
    it('takes the nearest slopes where the point is between areas', () => {
        const a = dir(wide(main.resorts[0], 3)), b = dir(wide(eu.resorts[0], 0.5));
        expect(pickArea(a, b, 47.03, 12.0)?.dir).toBe('main'); // 0.3 km from the box, the other 1.7 km
        expect(pickArea(a, b, 47.042, 12.0)?.dir).toBe('eu'); // 1.7 km, the other 0.4 km
    });
    it('takes a recorded area within 40 km where no other is within 15 km', () => {
        expect(pickArea(main, eu, 47.2, 12.0)).toEqual({dir: 'main', info: main.resorts[0]});
        expect(pickArea(main, null, 47.05, 12.0)?.dir).toBe('main');
    });
    it('does not let an area without sun data stand before one that has it', () => {
        const none = dir(at('No block', 47.05, 12.0, 0));
        expect(pickArea(dir(wide(main.resorts[0], 8)), none, 47.05, 12.0)?.dir).toBe('main');
    });
    it('takes a European area only within 15 km', () => {
        expect(pickArea(main, eu, 48.1, 12.0)).toEqual({dir: 'eu', info: eu.resorts[1]});
        expect(pickArea(main, eu, 48.2, 12.0)).toBeNull();
    });
    it('works with either directory missing', () => {
        expect(pickArea(null, eu, 47.05, 12.0)).toEqual({dir: 'eu', info: eu.resorts[0]});
        expect(pickArea(main, null, 48.1, 12.0)).toBeNull();
        expect(pickArea(null, null, 47.0, 12.0)).toBeNull();
    });
});

describe('blockWanted', () => {
    it('asks for a block only where the area has one', () => {
        expect(blockWanted(at('A', 47, 12, 2544))).toBe(true);
        expect(blockWanted(at('B', 47, 12, 0))).toBe(false);
    });
});

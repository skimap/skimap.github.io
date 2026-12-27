import {describe, expect, it} from 'vitest'
import {DIRS, isSunlit} from './light'
import {localToDate} from './clock'
import {sunPosition} from './position'
import {SHINE_STEPS, shineAt, toneAt} from './shine'
import type {SunBlock} from './format'
import type {Forecast} from './forecast'

const TZ = 'Europe/Vienna';
const YMD = '2026-01-15';
const at = (minutes: number) => ({ymd: YMD, minutes});

/** Samples with a level skyline all round, each `half degrees` high. */
function block(...skylines: number[]): SunBlock {
    const horizon = new Uint8Array(skylines.length * DIRS);
    skylines.forEach((h, s) => horizon.fill(h, s * DIRS, (s + 1) * DIRS));
    const n = skylines.length;
    return {info: {lat: 47.2, lon: 12.7, tz: TZ} as SunBlock['info'], edges: [{id: 1, name: null, start: 0, count: n}],
        lon: new Float64Array(n), lat: new Float64Array(n), aspect: new Uint8Array(n), horizon};
}

describe('shineAt', () => {
    it('is full sun at noon over a low skyline and full shade behind a high one', () => {
        expect([...shineAt(block(0, 120), at(720))]).toEqual([SHINE_STEPS, 0]);
    });
    it('fades in without a jump, also within a minute', () => {
        const b = block(0, 20, 30);
        let last = shineAt(b, at(480)).slice();
        for (let m = 480.5; m <= 720; m += 0.5) {
            const now = shineAt(b, at(m)).slice();
            now.forEach((v, s) => expect(Math.abs(v - last[s]), `sample ${s} at ${m}`).toBeLessThanOrEqual(4));
            last = now;
        }
        expect([...last]).toEqual([SHINE_STEPS, SHINE_STEPS, SHINE_STEPS]);
    });
    it('is more than half where the run card says sun', () => {
        const b = block(20);
        for (let m = 480; m <= 1020; m += 7) {
            const lit = isSunlit(b.horizon, 0, sunPosition(localToDate(TZ, YMD, m), 47.2, 12.7));
            const shine = shineAt(b, at(m))[0] / SHINE_STEPS;
            if (lit) expect(shine).toBeGreaterThanOrEqual(0.5); else expect(shine).toBeLessThanOrEqual(0.5);
        }
    });
    it('is all shade before sunrise', () => {
        expect([...shineAt(block(0, 0), at(300))]).toEqual([0, 0]);
    });
});

describe('toneAt', () => {
    const clouds = (byHour: Record<number, number>): Forecast => ({fetchedAt: 0, hours: Object.entries(byHour)
        .map(([h, cloud]) => ({t: `${YMD}T${h.padStart(2, '0')}:00`, temp: 0, cloud, snow: 0}))});
    it('is sun without a forecast', () => expect(toneAt(null, at(715))).toBe(0));
    it('keeps the hour until its last ten minutes, then turns to the next', () => {
        const f = clouds({10: 0, 11: 100});
        expect([600, 640, 650, 655, 659.99, 660].map(m => toneAt(f, at(m)))).toEqual([0, 0, 0, 1, 2, 2]);
    });
});

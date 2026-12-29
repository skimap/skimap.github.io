import {describe, expect, it} from 'vitest'
import {CALM, LIVELY, spring} from './spring'

const samples = (s: ReturnType<typeof spring>) => Array.from({length: 200}, (_, i) => s.at(s.end * i / 199));

describe('spring', () => {
    it('starts where the finger left it, at the speed it had, and ends at its goal', () => {
        for (const z of [LIVELY, CALM]) {
            const s = spring({from: 100, to: 400, v: 900, z});
            expect(s.at(0)).toEqual({x: 100, v: 900});
            expect(s.at(.002).x).toBeCloseTo(100 + 900 * .002, 0);
            expect(s.at(s.end)).toEqual({x: 400, v: 0});
            expect(Math.abs(s.at(s.end - .001).x - 400)).toBeLessThan(1);
        }
    });
    it('gives a speed that is the change of its place', () => {
        for (const z of [LIVELY, CALM]) {
            const s = spring({from: 0, to: 300, v: -500, z});
            for (const t of [.05, .15, .3]) expect((s.at(t + 1e-5).x - s.at(t - 1e-5).x) / 2e-5).toBeCloseTo(s.at(t).v, 1);
        }
    });
    it('goes a little past its goal when lively, and never when calm', () => {
        const most = (z: number) => Math.max(...samples(spring({from: 0, to: 400, z})).map(p => p.x));
        expect(most(LIVELY)).toBeGreaterThan(401);
        expect(most(LIVELY)).toBeLessThan(412);
        expect(most(CALM)).toBeLessThanOrEqual(400);
    });
    it('is over in about half a second, and at once when there is nowhere to go', () => {
        const s = spring({from: 0, to: 400});
        expect(s.end).toBeGreaterThan(.35);
        expect(s.end).toBeLessThan(.75);
        expect(spring({from: 5, to: 5}).end).toBe(0);
    });
});

import {describe, expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'
import {CALM, curve, FADE_MS, LIVELY, POP, SMALL, spring} from './spring'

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

describe('curve', () => {
    it('is the spring that index.css plays for buttons, switches and arrows', () => {
        const css = readProjectFile('src/index.css'), {ms, easing} = curve(SMALL);
        expect(css).toContain(`--small-ms: ${ms}ms;`);
        expect(css).toContain(`--small: ${easing};`);
        expect(css).toContain(`--fade-ms: ${FADE_MS}ms;`);
    });
    it('goes from 0 to 1 and a little past it', () => {
        const at = curve(SMALL).easing.slice(7, -1).split(', ').map(Number);
        expect([at[0], at[at.length - 1]]).toEqual([0, 1]);
        expect(Math.max(...at)).toBeGreaterThan(1.01);
        expect(Math.max(...at)).toBeLessThan(1.05);
    });
    it('settles sooner for small things than for lists', () => {
        expect(spring({from: 0, to: 300, ...SMALL}).end).toBeLessThan(spring({from: 0, to: 300, ...POP}).end);
    });
});

import {describe, expect, it} from 'vitest'
import {createFollowDriver, ARRIVED_MS} from './followDriver'
import {OFF_S, type Fix, type RouteOk} from './follow'
import {createWakeLock} from './wakeLock'
import type {LatLon} from './graph'

// A route going north along lon 12 from lat 47.000 to 47.010 (about 1.1 km), one ski step.
const ROUTE: RouteOk = {
    ok: true, total: 300, lifts: 0, steepest: 20, steepestEst: false,
    steps: [{kind: 'ski', name: 'A', time: 300, grade: 20, coords: [[12, 47], [12, 47.01]], startOffset: 0, est: false, run: -1, runGrade: null}],
};
const TO: LatLon = [47.01, 12];
const fix = (lat: number, lon: number, t: number): Fix => ({at: [lat, lon], accuracy: 5, t});
const ON = (t: number) => fix(47.002, 12, t);
const OFF = (t: number) => fix(47.002, 12.01, t); // ~760 m east
const S = 1000;

function started() {
    const d = createFollowDriver();
    d.setRoute(ROUTE, TO, 0);
    return d;
}
/** After Go: the first fix plans from the skier and the new route arrives. */
function underway(t0 = 0) {
    const d = started();
    expect(d.fix(ON(t0), t0)).toEqual([{type: 'reroute', at: [47.002, 12]}]);
    d.setRoute({...ROUTE}, TO, t0);
    return d;
}

describe('follow driver', () => {
    it('plans from the first good fix and ignores a poor one', () => {
        const d = started();
        expect(d.fix({...ON(0), accuracy: 200}, 0)).toEqual([]);
        expect(d.fix(ON(S), S)).toEqual([{type: 'reroute', at: [47.002, 12]}]);
        expect(d.fix(ON(2 * S), 2 * S)).toEqual([]);
    });
    it('does not stop on a timeout or an unavailable position, only on denied', () => {
        const d = underway();
        expect(d.error('locate.timeout')).toEqual([]);
        expect(d.error('locate.unavailable')).toEqual([]);
        expect(d.error('locate.denied')).toEqual([{type: 'stop'}]);
    });
    it('re-routes after 15 s off the route, and not again within 15 s', () => {
        const d = underway();
        let t = 0;
        const acts: number[] = [];
        for (t = S; t <= 40 * S; t += S) {
            d.fix(OFF(t), t);
            if (d.tick(t).length) acts.push(t);
            if (acts.length && acts.length < 3) { /* the new route has not arrived: asks again only after OFF_S */ }
        }
        // off since 1 s: first ask at 16 s, then every 15 s while still off
        expect(acts).toEqual([(1 + OFF_S) * S, (1 + 2 * OFF_S) * S].filter(x => x <= 40 * S));
        expect(acts[1] - acts[0]).toBeGreaterThanOrEqual(OFF_S * S);
    });
    it('retries "no way" after 15 s, only while the last fix is under 30 s old', () => {
        const d = underway(); // asked at 0
        d.fix(OFF(S), S);
        d.setRoute(null, TO, 2 * S); // the re-route found no way
        expect(d.tick(3 * S)).toEqual([]); // within OFF_S of the last ask
        expect(d.tick(OFF_S * S)).toEqual([{type: 'reroute', at: [47.002, 12.01]}]);
        expect(d.tick((OFF_S + 5) * S)).toEqual([]); // not again within OFF_S
        expect(d.tick(2 * OFF_S * S)).toEqual([{type: 'reroute', at: [47.002, 12.01]}]); // last fix 29 s old
        // the last fix (1 s) is now over 30 s old: waiting for position, no retry
        expect(d.tick(3 * OFF_S * S)).toEqual([]);
        // a fresh fix makes it due again
        d.fix(OFF(50 * S), 50 * S);
        expect(d.tick(3 * OFF_S * S + S)).toEqual([{type: 'reroute', at: [47.002, 12.01]}]);
    });
    it('says arrived, then stops 4 s later, once', () => {
        const d = underway();
        d.fix(fix(47.0099, 12, S), S);
        expect(d.follow.arrived).toBe(true);
        expect(d.tick(S + ARRIVED_MS - 1)).toEqual([]);
        expect(d.tick(S + ARRIVED_MS)).toEqual([{type: 'stop'}]);
        expect(d.tick(S + ARRIVED_MS + S)).toEqual([]);
    });
    it('starts progress afresh on a new route, seeded from the latest fix', () => {
        const d = underway();
        d.fix(fix(47.005, 12, S), S);
        const along = d.follow.along;
        expect(along).toBeGreaterThan(400);
        d.setRoute({...ROUTE}, TO, 2 * S);
        expect(d.follow.along).toBeGreaterThan(400);
        expect(d.follow.lastFix).toBe(S);
    });
});

describe('a break at a stop', () => {
    const m = (n: number) => n / 111195;
    const EAST = (n: number) => 12 + n / (111195 * Math.cos(47 * Math.PI / 180));
    const ski = (a: number, b: number) => ({...ROUTE.steps[0], coords: [[12, a], [12, b]] as [number, number][]});
    // the stop is half way, at 47.005
    const HALF: RouteOk = {...ROUTE, steps: [ski(47, 47.005), ski(47.005, 47.01)], stops: [{step: 1, at: 150, pause: 2700}]};
    const REST: RouteOk = {...ROUTE, steps: [ski(47.005, 47.01)]};
    const MIN = 60 * S;
    /** On the way, 100 m before the stop. */
    const before = () => {
        const d = createFollowDriver();
        d.setRoute(HALF, TO, 0);
        d.fix(ON(0), 0);
        d.setRoute({...HALF}, TO, 0);
        expect(d.fix(fix(47.005 - m(100), 12, 10 * S), 10 * S)).toEqual([]);
        expect(d.until).toBeNull();
        return d;
    };
    /** At the stop since 20 s, with the rest of the way planned. */
    const resting = () => {
        const d = before();
        expect(d.fix(fix(47.005, 12, 20 * S), 20 * S)).toEqual([{type: 'reroute', at: [47.005, 12]}]);
        expect(d.until).toBe(20 * S + 45 * MIN);
        expect(d.setRoute(REST, TO, 21 * S)).toEqual([]);
        return d;
    };
    /** A fix and a tick each second. */
    const stay = (d: ReturnType<typeof before>, lon: number, from: number, to: number) => {
        const acts = [];
        for (let t = from; t <= to; t += S) acts.push(...d.fix(fix(47.005, lon, t), t), ...d.tick(t));
        return acts;
    };
    it('begins there, once, and plans the rest of the way', () => {
        const d = resting();
        expect(stay(d, 12, 22 * S, 60 * S)).toEqual([]);
        expect(d.until).toBe(20 * S + 45 * MIN);
    });
    it('in a hut 90 m beside the slope is no leaving of the way; once it is over, that is', () => {
        const d = resting();
        expect(stay(d, EAST(90), 22 * S, 5 * MIN)).toEqual([]);
        const over = 20 * S + 45 * MIN;
        expect(stay(d, EAST(90), over - 20 * S, over - S)).toEqual([]);
        expect(stay(d, EAST(90), over, over)).toEqual([{type: 'reroute', at: [47.005, EAST(90)]}]);
        expect(d.until).toBeNull();
    });
    it('ends when the skier goes on early, and then the way is planned to leave now', () => {
        const d = resting();
        expect(stay(d, EAST(400), 5 * MIN, 5 * MIN + (OFF_S - 1) * S)).toEqual([]);
        expect(stay(d, EAST(400), 5 * MIN + OFF_S * S, 5 * MIN + OFF_S * S)).toEqual([{type: 'reroute', at: [47.005, EAST(400)]}]);
        expect(d.until).toBeNull();
    });
    it('is not ended by one wild position, nor by the silence after it', () => {
        const d = resting();
        stay(d, EAST(400), 5 * MIN, 5 * MIN);
        for (let t = 5 * MIN; t < 6 * MIN; t += S) expect(d.tick(t)).toEqual([]);
        expect(stay(d, 12, 6 * MIN, 7 * MIN)).toEqual([]);
        expect(d.until).not.toBeNull();
    });
    it('runs on without a position', () => {
        const d = resting();
        d.tick(44 * MIN);
        expect(d.until).not.toBeNull();
        d.tick(46 * MIN);
        expect(d.until).toBeNull();
    });
    it('does not begin where a gap in the position has jumped past the stop', () => {
        const d = before();
        expect(d.fix(fix(47.0085, 12, 5 * MIN), 5 * MIN)).toEqual([]);
        expect(d.until).toBeNull();
    });
    it('begins at once when Go is tapped at the stop', () => {
        const d = createFollowDriver();
        const here: RouteOk = {...REST, stops: [{step: 0, at: 0, pause: 900}]};
        d.setRoute(here, TO, 0);
        d.fix(fix(47.005, 12, 0), 0);
        expect(d.setRoute({...here}, TO, S)).toEqual([{type: 'reroute', at: [47.005, 12]}]);
        expect(d.until).toBe(S + 900 * S);
    });
});

describe('wake lock', () => {
    const fake = () => {
        const locks: {released: boolean}[] = [];
        const nav = {wakeLock: {request: async () => { const l = {released: false}; locks.push(l); return {release: async () => { l.released = true; }}; }}};
        return {locks, nav};
    };
    const tick = () => new Promise(r => setTimeout(r, 0));
    it('holds one lock, not a second on a repeated ask, and releases it on stop', async () => {
        const {locks, nav} = fake();
        const w = createWakeLock(nav);
        w.acquire(); w.acquire();
        await tick();
        w.acquire();
        expect(locks).toHaveLength(1);
        w.release();
        expect(locks[0].released).toBe(true);
    });
    it('asks again once the system dropped the lock, and releases a lock that arrives after stop', async () => {
        const {locks, nav} = fake();
        const w = createWakeLock(nav);
        w.acquire();
        await tick();
        w.released(); w.acquire();
        await tick();
        expect(locks).toHaveLength(2);
        const late = fake();
        const w2 = createWakeLock(late.nav);
        w2.acquire();
        w2.release();
        await tick();
        expect(late.locks[0].released).toBe(true);
    });
    it('does nothing without wake lock support or when refused', async () => {
        createWakeLock({}).acquire();
        const w = createWakeLock({wakeLock: {request: () => Promise.reject(new Error('no'))}});
        w.acquire();
        await tick();
        w.acquire();
    });
    it('a new route clears the arrival, so the follow does not stop at once', () => {
        const d = underway();
        d.fix({at: TO, accuracy: 5, t: S}, S); // standing on the pin: arrived
        expect(d.follow.arrived).toBe(true);
        d.fix(ON(S + 500), S + 500); // the skier rides on: a later fix elsewhere
        d.setRoute({...ROUTE}, TO, 2 * S); // a new route, planned from there
        expect(d.tick(2 * S + 5000)).toEqual([]); // the old arrival would end the follow here
    });
});

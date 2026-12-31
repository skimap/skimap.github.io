import {describe, expect, it} from 'vitest'
import type {LatLon, RouteResult, Step} from './graph'
import {ARRIVE_M, barInfo, MAX_ACC_M, NO_FIX_S, OFF_M, OFF_S, onFix, onTick, startFollow, stepLength, stopsPassed, WINDOW, type Fix, type Follow} from './follow'

type Ok = RouteResult & {ok: true}
const LAT = 46, M = 1 / 111195 // degrees of latitude per metre
const KLON = 1 / (111195 * Math.cos(LAT * Math.PI / 180))

/** Point x metres east, y metres north of the origin. */
const at = (x: number, y: number): LatLon => [LAT + y * M, 10 + x * KLON]
const lonlat = (p: LatLon): [number, number] => [p[1], p[0]]

function mkStep(pts: [number, number][], time = 100, kind: Step['kind'] = 'ski'): Step {
    return {kind, name: null, time, grade: null, coords: pts.map(([x, y]) => lonlat(at(x, y))), startOffset: 0, est: false, run: -1, runGrade: null}
}
const mkRoute = (steps: Step[]): Ok => ({ok: true, steps, total: 0, lifts: 0, steepest: null, steepestEst: false})
const fix = (p: LatLon, t: number, accuracy = 5): Fix => ({at: p, accuracy, t})

// three straight steps going east: 0-1000, 1000-2000, 2000-3000 m
const straight = mkRoute([mkStep([[0, 0], [1000, 0]], 100), mkStep([[1000, 0], [2000, 0]], 200), mkStep([[2000, 0], [3000, 0]], 300)])
const END = at(3000, 0)

describe('follow', () => {
    it('advances step and along on a straight route', () => {
        let f = startFollow()
        f = onFix(straight, f, fix(at(500, 0), 1000), END)
        expect(f.step).toBe(0)
        expect(f.along).toBeCloseTo(500, 0)
        const left1 = barInfo(straight, f, 1000).distLeft
        f = onFix(straight, f, fix(at(1500, 3), 2000), END)
        expect(f.step).toBe(1)
        expect(f.along).toBeCloseTo(500, 0)
        f = onFix(straight, f, fix(at(2600, 0), 3000), END)
        expect(f.step).toBe(2)
        const left2 = barInfo(straight, f, 3000).distLeft
        expect(left2).toBeLessThan(left1)
        expect(left2).toBeCloseTo(400, 0)
        expect(barInfo(straight, f, 3000).next).toBeNull()
    })

    it('computes the remaining time', () => {
        const f: Follow = {...startFollow(), step: 1, along: 250, lastFix: 0}
        const b = barInfo(straight, f, 0)
        expect(b.timeLeft).toBeCloseTo(200 * 0.75 + 300, 3)
        expect(b.distLeft).toBeCloseTo(750 + stepLength(straight.steps[2]), 3)
        expect(b.next).toBe(straight.steps[2])
    })

    it('counts the breaks still ahead, and what is left of the one that has begun', () => {
        const r = {...straight, stops: [{step: 1, at: 100, pause: 900}, {step: 2, at: 1200, pause: 1800}]}
        const f = (step: number): Follow => ({...startFollow(), step, along: 500, lastFix: 0})
        expect(barInfo(r, f(0), 0).timeLeft).toBeCloseTo(50 + 200 + 300 + 2700, 3)
        expect(barInfo(r, f(0), 0, 2).timeLeft).toBeCloseTo(2 * 550 + 2700, 3)
        expect(barInfo(r, f(1), 0).timeLeft).toBeCloseTo(100 + 300 + 1800, 3)
        expect(barInfo(r, f(1), 0).rest).toBeNull()
        const b = barInfo(r, f(1), 60_000, 1, 660_000)
        expect(b.rest).toEqual({left: 600, until: 660_000})
        expect(b.timeLeft).toBeCloseTo(100 + 300 + 1800 + 600, 3)
        expect(barInfo(r, f(1), 700_000, 1, 660_000).rest).toBeNull()
    })

    it('leaves a stop behind once its place on the way is reached, and names the one that comes next', () => {
        const r = {...straight, stops: [{step: 1, at: 100}, {step: 3, at: 600}]}
        const go = (x: number) => onFix(r, x > 1000 ? {...startFollow(), step: 1} : startFollow(), fix(at(x, 0), 1000), END)
        expect(stopsPassed(r, startFollow())).toBe(0)
        expect(barInfo(r, go(500), 1000).stop).toBe(0)
        expect(stopsPassed(r, go(500))).toBe(0)
        expect(stopsPassed(r, go(1000 - ARRIVE_M + 5))).toBe(1)
        expect(barInfo(r, go(1000 - ARRIVE_M + 5), 1000).stop).toBeNull()
        expect(stopsPassed(r, go(1500))).toBe(1)
        expect(barInfo(r, go(1500), 1000).stop).toBeNull()
        expect(barInfo(r, {...go(2500), step: 2}, 1000).stop).toBe(1)
        expect(stopsPassed(straight, go(1500))).toBe(0)
    })

    it('leaves a point in the middle of a step behind there, and never names it', () => {
        const r = {...straight, stops: [{step: 1, at: 200, along: 500}]}
        const go = (x: number) => onFix(r, {...startFollow(), step: 1}, fix(at(x, 0), 1000), END)
        expect([go(1400), go(1490), go(1900)].map(f => stopsPassed(r, f))).toEqual([0, 1, 1])
        expect(stopsPassed(r, {...startFollow(), step: 2})).toBe(1)
        expect(barInfo(r, onFix(r, startFollow(), fix(at(500, 0), 1000), END), 1000).stop).toBeNull()
    })

    it('ignores a fix with bad accuracy', () => {
        const f0 = onFix(straight, startFollow(), fix(at(100, 0), 0), END)
        const f1 = onFix(straight, f0, fix(at(1500, 200), 1000, MAX_ACC_M + 30), END)
        expect(f1).toBe(f0)
    })

    it('never re-routes on a 20 m / 45 m wobble', () => {
        let f = startFollow()
        for (let t = 0; t <= 60; t += 3) {
            f = onFix(straight, f, fix(at(300 + t, t % 6 === 0 ? 20 : 45), t * 1000), END)
            expect(onTick(f, t * 1000).reroute).toBe(false)
            expect(onTick(f, t * 1000 + 2000).reroute).toBe(false)
        }
    })

    it('re-routes after 15 s continuously off, and a good fix resets the clock', () => {
        let f = onFix(straight, startFollow(), fix(at(300, 45), 0), END)
        expect(f.offSince).toBe(0)
        expect(onTick(f, (OFF_S - 1) * 1000).reroute).toBe(false)
        expect(onTick(f, OFF_S * 1000).reroute).toBe(true)

        f = onFix(straight, f, fix(at(310, 45), 5000), END)
        expect(f.offSince).toBe(0) // still the same excursion
        f = onFix(straight, f, fix(at(320, 5), 10000), END) // back on route
        expect(f.offSince).toBeNull()
        f = onFix(straight, f, fix(at(330, 45), 12000), END)
        expect(onTick(f, 12000 + 14000).reroute).toBe(false)
        expect(onTick(f, 12000 + OFF_S * 1000).reroute).toBe(true)
        expect(OFF_M).toBe(40)
    })

    it('searches only a window of steps: a later step over the current line does not capture', () => {
        // steps 0..4; step 4 runs back along step 1's line, offset by nothing
        const r = mkRoute([
            mkStep([[0, 0], [500, 0]]),
            mkStep([[500, 0], [500, 500]]),
            mkStep([[500, 500], [800, 500]]),
            mkStep([[800, 500], [800, 0]]),
            mkStep([[800, 0], [500, 0], [0, 0]]), // back over step 0's line
        ])
        expect(WINDOW).toBe(3)
        let f = startFollow()
        // nearest to step 4 (10 m) yet within OFF_M of step 1's line (30 m): the window keeps us off step 4
        f = onFix(r, f, fix(at(530, 10), 1000), at(0, 0))
        expect(f.step).toBeLessThan(3)
        expect(f.offSince).toBeNull()
        expect(f.arrived).toBe(false)
        f = onFix(r, f, fix(at(530, 12), 2000), at(0, 0))
        expect(f.step).toBeLessThan(3)
    })

    it('finds the right step after a long gap, then resumes the window', () => {
        const r = mkRoute(Array.from({length: 7}, (_, i) => mkStep([[i * 500, 0], [(i + 1) * 500, 0]])))
        const to = at(3500, 0)
        let f = onFix(r, startFollow(), fix(at(100, 0), 0), to)
        expect(f.step).toBe(0)
        f = onFix(r, f, fix(at(2750, 0), 120000), to) // step 5 after a 120 s gap
        expect(f.step).toBe(5)
        expect(f.offSince).toBeNull()
        for (let t = 3; t <= OFF_S + 3; t += 3) {
            f = onFix(r, f, fix(at(2750 + t * 5, 0), 120000 + t * 1000), to)
            expect(f.step).toBe(5)
            expect(onTick(f, 120000 + t * 1000).reroute).toBe(false)
        }
        expect(f.offSince).toBeNull()
    })

    it('only moves forward on the current step', () => {
        let f = onFix(straight, startFollow(), fix(at(400, 0), 0), END)
        f = onFix(straight, f, fix(at(390, 0), 1000), END)
        expect(f.along).toBeCloseTo(400, 0)
        f = onFix(straight, f, fix(at(100, 0), 2000), END)
        expect(f.step).toBe(0)
        expect(f.along).toBeCloseTo(400, 0)
    })

    it('does not flicker between steps at a junction', () => {
        let f = onFix(straight, startFollow(), fix(at(995, 0), 0), END)
        const seen: number[] = []
        // noisy fixes either side of the junction at 1000 m
        for (const [i, x] of [1003, 997, 1004, 996, 1006, 994].entries()) {
            f = onFix(straight, f, fix(at(x, i % 2 ? 3 : -3), 1000 * (i + 1)), END)
            seen.push(f.step)
        }
        expect(seen).toEqual([...seen].sort((a, b) => a - b)) // never goes back
        f = onFix(straight, f, fix(at(1040, 0), 9000), END)
        expect(f.step).toBe(1)
    })

    it('arrives within 30 m of the end on the last step only', () => {
        let f: Follow = {...startFollow(), step: 2, along: 900}
        f = onFix(straight, f, fix(at(2990, 0), 1000), END)
        expect(f.arrived).toBe(true)
        expect(onTick(f, 2000).reroute).toBe(false)
        expect(barInfo(straight, f, 2000).arrived).toBe(true)
        expect(ARRIVE_M).toBe(30)

        // switchback: step 0 passes within 30 m of the destination, which is the end of step 4
        const sw = mkRoute([
            mkStep([[0, 100], [200, 100]]),
            mkStep([[200, 100], [200, 600]]),
            mkStep([[200, 600], [600, 600]]),
            mkStep([[600, 600], [600, 100]]),
            mkStep([[600, 100], [200, 50], [20, 50]]),
        ])
        const to = at(20, 50)
        let g = onFix(sw, startFollow(), fix(at(10, 100), 1000), to)
        expect(g.step).toBe(0)
        expect(g.arrived).toBe(false)
        g = onFix(sw, {...g, step: 1}, fix(at(200, 300), 2000), to)
        expect(g.arrived).toBe(false)
    })

    it('arrives when the last step is only 3 m or 0 m long', () => {
        const short = mkRoute([mkStep([[0, 0], [1000, 0]]), mkStep([[1000, 0], [1003, 0]])])
        const f = onFix(short, {...startFollow(), step: 0, along: 900}, fix(at(1003, 0), 1000), at(1003, 0))
        expect(f.arrived).toBe(true)
        expect(f.step).toBe(1)
        const zero = mkRoute([mkStep([[0, 0], [1000, 0]]), mkStep([[1000, 0]])])
        const g = onFix(zero, {...startFollow(), step: 0, along: 900}, fix(at(1000, 0), 1000), at(1000, 0))
        expect(g.arrived).toBe(true)
        expect(barInfo(zero, g, 1000).arrived).toBe(true)
    })

    it('does not arrive within 30 m of the end while more than 30 m of route is left', () => {
        // the last step goes out and comes back: at (10, 45) the pin is 10 m away, but 500 m of route remain
        const loop = mkRoute([mkStep([[0, 0], [10, 0]]), mkStep([[10, 0], [10, 300], [20, 300], [20, 50]])])
        const f = onFix(loop, startFollow(), fix(at(10, 45), 1000), at(20, 50))
        expect(f.arrived).toBe(false)
    })

    it('follows a fix that jumps two steps ahead', () => {
        let f = onFix(straight, startFollow(), fix(at(500, 0), 1000), END)
        f = onFix(straight, f, fix(at(2500, 0), 2000), END)
        expect(f.step).toBe(2)
        expect(f.along).toBeCloseTo(500, 0)
    })

    it('does not arrive near the end when the last step is in the window but we are on an earlier one', () => {
        const sw = mkRoute([
            mkStep([[0, 60], [300, 60]]),
            mkStep([[300, 60], [300, 400]]),
            mkStep([[300, 400], [100, 400], [20, 50]]),
        ])
        const to = at(20, 50)
        const g = onFix(sw, startFollow(), fix(at(10, 70), 1000), to) // 22 m from `to`, nearest to step 0
        expect(g.step).toBe(0)
        expect(g.arrived).toBe(false)
    })

    it('uses the window from step 0 on the first fix of a round trip', () => {
        const rt = mkRoute([
            mkStep([[0, -15], [300, -15]]),
            mkStep([[300, -15], [300, 500]]),
            mkStep([[300, 500], [0, 500]]),
            mkStep([[0, 500], [0, 0]]), // ends at the start
        ])
        const to = at(0, 0)
        const g = onFix(rt, startFollow(), fix(at(2, -1), 1000), to) // 2 m from the last step, 14 m from step 0
        expect(g.step).toBe(0)
        expect(g.arrived).toBe(false)
    })

    it('waits when there is no fix for 30 s, never re-routes, and the next fix clears it', () => {
        let f = onFix(straight, startFollow(), fix(at(300, 45), 0), END)
        expect(onTick(f, 1000).waiting).toBe(false)
        const t = onTick(f, NO_FIX_S * 1000)
        expect(t).toEqual({reroute: false, waiting: true})
        expect(barInfo(straight, f, NO_FIX_S * 1000).waiting).toBe(true)
        f = onFix(straight, f, fix(at(310, 5), 31000), END)
        expect(onTick(f, 32000).waiting).toBe(false)
        // no fix ever yet: waiting
        expect(onTick(startFollow(), 5000)).toEqual({reroute: false, waiting: true})
    })

    it('does not re-route on the first tick after a long gap, off route or not', () => {
        let f = onFix(straight, startFollow(), fix(at(300, 45), 0), END) // off, clock starts at 0
        // 120 s gap, then ticks before any new fix
        expect(onTick(f, 120000).reroute).toBe(false)
        // first fix after the gap is still off route: clock restarts from it, not from 0
        f = onFix(straight, f, fix(at(320, 45), 120000), END)
        expect(f.offSince).toBe(120000)
        expect(onTick(f, 120000 + 1000).reroute).toBe(false)
        expect(onTick(f, 120000 + OFF_S * 1000).reroute).toBe(true)
    })
})

// A route planned from where you stand to the same point has no steps: you are there.
describe('follow on an empty route', () => {
    const empty = mkRoute([])
    it('barInfo does not throw and shows nothing left', () => {
        const b = barInfo(empty, startFollow(), 1000)
        expect(b.distLeft).toBe(0)
        expect(b.timeLeft).toBe(0)
        expect(b.next).toBeNull()
    })
    it('onFix at the destination arrives', () => {
        const f = onFix(empty, startFollow(), fix(at(0, 0), 1000), at(5, 0))
        expect(f.arrived).toBe(true)
        expect(f.lastFix).toBe(1000)
    })
    it('onFix away from the destination does not arrive', () => {
        const f = onFix(empty, startFollow(), fix(at(0, 0), 1000), at(ARRIVE_M + 200, 0))
        expect(f.arrived).toBe(false)
    })
})

// Pure logic for following a planned route: progress along the steps, off-route and arrival detection.
// No timers and no map in here; the caller feeds it GPS fixes and a clock.
import type {LatLon, RouteResult, Step} from './graph'

export type RouteOk = RouteResult & {ok: true}

export const OFF_M = 40 // further than this from the route counts as off it
export const OFF_S = 15 // ...for this many seconds before we re-route
export const MAX_ACC_M = 50 // fixes less accurate than this are ignored
export const ARRIVE_M = 30
export const NO_FIX_S = 30 // no fix for this long: waiting for GPS, never re-route
export const WINDOW = 3 // steps searched from the current one, so a route doubling back can't capture us
const TIE_M = 5 // a later step must beat the current one by this much to take over (no flicker at junctions)

export interface Fix { at: LatLon; accuracy: number; t: number } // t in ms
export interface Follow {
    step: number
    along: number
    offSince: number | null
    lastFix: number | null
    arrived: boolean
}

const M_PER_DEG = 111195

export function startFollow(): Follow {
    return {step: 0, along: 0, offSince: null, lastFix: null, arrived: false}
}

/** Metres per degree of longitude at a latitude. */
function lonScale(lat: number): number {
    return M_PER_DEG * Math.cos(lat * Math.PI / 180)
}

/** Metres between two places. */
export function dist(a: LatLon, b: LatLon): number {
    const k = lonScale((a[0] + b[0]) / 2)
    return Math.hypot((a[0] - b[0]) * M_PER_DEG, (a[1] - b[1]) * k)
}

export function stepLength(s: Step): number {
    let n = 0
    for (let i = 1; i < s.coords.length; i++) {
        const [x0, y0] = s.coords[i - 1], [x1, y1] = s.coords[i]
        n += dist([y0, x0], [y1, x1])
    }
    return n
}

/** Closest point of a step's polyline to p: distance from it and metres along from the step's start. */
function project(s: Step, p: LatLon): {d: number; along: number} {
    const k = lonScale(p[0])
    const px = p[1] * k, py = p[0] * M_PER_DEG
    let best = {d: Infinity, along: 0}
    let acc = 0
    for (let i = 1; i < s.coords.length; i++) {
        const ax = s.coords[i - 1][0] * k, ay = s.coords[i - 1][1] * M_PER_DEG
        const bx = s.coords[i][0] * k, by = s.coords[i][1] * M_PER_DEG
        const dx = bx - ax, dy = by - ay
        const len = Math.hypot(dx, dy)
        const u = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (len * len)))
        const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy))
        if (d < best.d) best = {d, along: acc + u * len}
        acc += len
    }
    if (s.coords.length === 1) {
        best = {d: Math.hypot(px - s.coords[0][0] * k, py - s.coords[0][1] * M_PER_DEG), along: 0}
    }
    return best
}

export function onFix(r: RouteOk, f: Follow, fix: Fix, to: LatLon): Follow {
    if (f.arrived || fix.accuracy > MAX_ACC_M) return f
    // planned from where you stand to the same point: no steps, so arrival is the distance alone
    if (r.steps.length === 0) return {...f, offSince: null, lastFix: fix.t, arrived: dist(fix.at, to) <= ARRIVE_M}

    const last = r.steps.length - 1
    // after a gap we may have moved far ahead: search the rest of the route once, then resume the normal
    // window. The first fix is not a gap: Go is tapped at the start, so it uses the window from step 0.
    const gap = f.lastFix !== null && fix.t - f.lastFix >= NO_FIX_S * 1000
    const hi = gap ? last : Math.min(last, f.step + WINDOW - 1)
    let best = {step: f.step, d: Infinity, along: f.along}
    let minD = Infinity
    for (let i = f.step; i <= hi; i++) {
        const p = project(r.steps[i], fix.at)
        minD = Math.min(minD, p.d)
        // the earliest step wins unless a later one is clearly closer
        if (p.d + (i === f.step ? 0 : TIE_M) < best.d || best.d === Infinity) best = {step: i, d: p.d, along: p.along}
    }
    // only forward: along never goes back on the current step
    const along = best.step === f.step ? Math.max(f.along, best.along) : best.along

    // after a gap the old off-route clock means nothing
    let offSince = f.offSince
    if (minD > OFF_M) {
        if (offSince === null || gap) offSince = fix.t
    } else offSince = null

    // Arrived: at the pin, and (the switchback guard) at most ARRIVE_M of route left from where we are on it.
    // A last step of a few metres never beats the one before it, so "on the last step" is not asked.
    let left = stepLength(r.steps[best.step]) - along
    for (let j = best.step + 1; j <= last; j++) left += stepLength(r.steps[j])
    const arrived = dist(fix.at, to) <= ARRIVE_M && left <= ARRIVE_M
    return {step: arrived ? last : best.step, along, offSince, lastFix: fix.t, arrived}
}

/** How many of the route's stops lie behind: their place on the route is reached, to ARRIVE_M. */
export function stopsPassed(r: RouteOk, f: Follow): number {
    const toEnd = r.steps[f.step] ? stepLength(r.steps[f.step]) - f.along : 0
    return (r.stops ?? []).filter(s => s.along !== undefined ? s.step < f.step || (s.step === f.step && f.along >= s.along - ARRIVE_M) : s.step <= f.step || (f.lastFix !== null && s.step === f.step + 1 && toEnd <= ARRIVE_M)).length
}

/** Where a stop of the route is on it. */
function stopPlace(r: RouteOk, step: number): LatLon | null {
    const at = r.steps[step]?.coords[0] ?? r.steps[r.steps.length - 1]?.coords.slice(-1)[0]
    return at ? [at[1], at[0]] : null
}

/** Seconds of break at the stops from the `from`th to the `to`th (not included) that are at most `near` metres from `at`. */
export function pauseAt(r: RouteOk, from: number, to: number, at: LatLon, near: number): number {
    return (r.stops ?? []).slice(from, to).reduce((n, s) => {
        const place = stopPlace(r, s.step)
        return place && dist(place, at) > near ? n : n + (s.pause ?? 0)
    }, 0)
}

function isWaiting(f: Follow, now: number): boolean {
    return f.lastFix === null || now - f.lastFix >= NO_FIX_S * 1000
}

export function onTick(f: Follow, now: number): {reroute: boolean; waiting: boolean} {
    const waiting = isWaiting(f, now)
    const reroute = !f.arrived && !waiting && f.offSince !== null && now - f.offSince >= OFF_S * 1000
    return {reroute, waiting}
}

export interface BarInfo {
    step: Step
    next: Step | null
    /** The stop between this step and the next one (index in the route's stops), else null. */
    stop: number | null
    distLeft: number
    /** With the breaks still to come. */
    timeLeft: number
    /** The break that has begun: the seconds left, and when it ends (ms). */
    rest: {left: number; until: number} | null
    waiting: boolean
    arrived: boolean
}

/** The bar's step on a route with no steps: a zero walk, which the bar reads as "Arrive". */
const THERE: Step = {kind: 'walk', name: null, time: 0, grade: null, coords: [], startOffset: 0, est: false, run: -1, runGrade: null}

/** `today`: how much longer slopes take than planned, as today's skiing shows. `until`: the end of the break that has begun. */
export function barInfo(r: RouteOk, f: Follow, now: number, today = 1, until: number | null = null): BarInfo {
    const i = Math.min(f.step, r.steps.length - 1)
    const step = r.steps[i] ?? THERE
    const len = stepLength(step)
    const frac = len > 0 ? Math.min(1, f.along / len) : 1
    let distLeft = len * (1 - frac)
    const time = (s: Step) => s.kind === 'ski' ? s.time * today : s.time
    let timeLeft = time(step) * (1 - frac)
    for (let j = i + 1; j < r.steps.length; j++) {
        distLeft += stepLength(r.steps[j])
        timeLeft += time(r.steps[j])
    }
    const passed = stopsPassed(r, f), rest = until !== null && until > now ? {left: (until - now) / 1000, until} : null
    timeLeft += (r.stops ?? []).slice(passed).reduce((n, s) => n + (s.pause ?? 0), rest?.left ?? 0)
    if (f.arrived) distLeft = timeLeft = 0
    const at = (r.stops ?? []).findIndex(s => s.step === i + 1 && s.along === undefined), stop = at >= 0 && at >= passed ? at : null
    return {step, next: r.steps[i + 1] ?? null, stop, distLeft, timeLeft, rest, waiting: isWaiting(f, now), arrived: f.arrived}
}

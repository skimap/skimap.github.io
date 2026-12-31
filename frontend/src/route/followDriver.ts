// The decisions of a route follow, apart from React and the clock: what to do on a fix, a tick or a position error.
// The caller passes `now` (ms, the same epoch clock as Fix.t) and carries out the actions it gets back.
import type {StringKey} from '../i18n'
import {dist, MAX_ACC_M, NO_FIX_S, OFF_S, onFix, onTick, pauseAt, startFollow, stopsPassed, type Fix, type Follow, type RouteOk} from './follow'
import type {LatLon} from './graph'

export const ARRIVED_MS = 4000
/** A break ends early once the skier has been further than this from where it began, for OFF_S: a hut beside the slope is nearer. */
const REST_M = 150

export type Action = {type: 'reroute'; at: LatLon} | {type: 'stop'}

export interface FollowDriver {
    readonly follow: Follow
    /** When the break that has begun at a stop ends (ms), else null. */
    readonly until: number | null
    /** The route being followed (a new one starts progress afresh); null when there is no way from here. */
    setRoute(route: RouteOk | null, to: LatLon | null, now: number): Action[]
    fix(fix: Fix, now: number): Action[]
    tick(now: number): Action[]
    error(key: StringKey): Action[]
}

export function createFollowDriver(): FollowDriver {
    let follow = startFollow()
    let route: RouteOk | null = null
    let to: LatLon | null = null
    let latest: Fix | null = null
    let askedAt: number | null = null // when we last asked for a route: never more often than OFF_S
    let asked = false // the route we were given at Go may start elsewhere: the first fix plans from the skier
    let fromHere = false
    let arrivedAt: number | null = null
    let stopped = false
    let rest: {until: number; at: LatLon; awaySince: number | null} | null = null
    let passed = 0 // stops of this route that have been reached

    const canAsk = (now: number) => askedAt === null || now - askedAt >= OFF_S * 1000
    const ask = (at: LatLon, now: number): Action[] => { askedAt = now; return [{type: 'reroute', at}] }
    const step = (r: RouteOk, d: LatLon, fix: Fix, now: number): Action[] => {
        follow = onFix(r, follow, fix, d)
        const before = passed
        passed = stopsPassed(r, follow)
        if (follow.arrived) { arrivedAt ??= now; return [] }
        // A gap in the position can jump past a stop: no break where nobody is.
        const pause = pauseAt(r, before, passed, fix.at, REST_M)
        if (!pause) return []
        // From here on the rest of the way is what counts, leaving when the break ends.
        rest = {until: now + pause * 1000, at: fix.at, awaySince: null}
        return ask(fix.at, now)
    }
    const goneOn = (at: LatLon, now: number): boolean => {
        if (!rest) return false
        rest.awaySince = dist(rest.at, at) > REST_M ? rest.awaySince ?? now : null
        return rest.awaySince !== null && now - rest.awaySince >= OFF_S * 1000
    }

    return {
        get follow() { return follow },
        get until() { return rest?.until ?? null },
        setRoute(r, d, now) {
            route = r
            to = d
            if (!r) return [] // "no way" keeps the state for the retry
            follow = startFollow()
            passed = 0
            arrivedAt = null
            stopped = false
            if (asked) {
                fromHere = true
                if (latest && d) return step(r, d, latest, now) // planned from that fix: the bar need not wait for the next
            }
            return []
        },
        fix(fix, now) {
            if (fix.accuracy > MAX_ACC_M) return []
            latest = fix
            if (!fromHere && !asked) { asked = true; return ask(fix.at, now) }
            const early = goneOn(fix.at, now)
            if (early) rest = null
            const acts = route && to ? step(route, to, fix, now) : []
            return early && !acts.length ? ask(fix.at, now) : acts
        },
        tick(now) {
            if (rest && now >= rest.until) rest = null
            if (arrivedAt !== null) {
                if (stopped || now - arrivedAt < ARRIVED_MS) return []
                stopped = true
                return [{type: 'stop'}]
            }
            if (!latest || !asked) return []
            if (now - latest.t >= NO_FIX_S * 1000) return [] // waiting for position: nothing to plan from
            if (!route) return canAsk(now) ? ask(latest.at, now) : []
            if (rest) return [] // beside the slope, in the hut
            return onTick(follow, now).reroute && canAsk(now) ? ask(latest.at, now) : []
        },
        // A timeout or a lost signal is a gap: the 30 s rule says "waiting". Only a refusal ends the follow.
        error(key) { return key === 'locate.denied' ? [{type: 'stop'}] : [] },
    }
}

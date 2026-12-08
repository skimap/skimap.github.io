// The decisions of a route follow, apart from React and the clock: what to do on a fix, a tick or a position error.
// The caller passes `now` (ms, the same epoch clock as Fix.t) and carries out the actions it gets back.
import type {StringKey} from '../i18n'
import {MAX_ACC_M, NO_FIX_S, OFF_S, onFix, onTick, startFollow, type Fix, type Follow, type RouteOk} from './follow'
import type {LatLon} from './graph'

export const ARRIVED_MS = 4000

export type Action = {type: 'reroute'; at: LatLon} | {type: 'stop'}

export interface FollowDriver {
    readonly follow: Follow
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

    const canAsk = (now: number) => askedAt === null || now - askedAt >= OFF_S * 1000
    const ask = (at: LatLon, now: number): Action[] => { askedAt = now; return [{type: 'reroute', at}] }
    const step = (r: RouteOk, d: LatLon, fix: Fix, now: number) => {
        follow = onFix(r, follow, fix, d)
        if (follow.arrived && arrivedAt === null) arrivedAt = now
    }

    return {
        get follow() { return follow },
        setRoute(r, d, now) {
            route = r
            to = d
            if (!r) return [] // "no way" keeps the state for the retry
            follow = startFollow()
            arrivedAt = null
            stopped = false
            if (asked) {
                fromHere = true
                if (latest && d) step(r, d, latest, now) // planned from that fix: the bar need not wait for the next
            }
            return []
        },
        fix(fix, now) {
            if (fix.accuracy > MAX_ACC_M) return []
            latest = fix
            if (!fromHere && !asked) { asked = true; return ask(fix.at, now) }
            if (route && to) step(route, to, fix, now)
            return []
        },
        tick(now) {
            if (arrivedAt !== null) {
                if (stopped || now - arrivedAt < ARRIVED_MS) return []
                stopped = true
                return [{type: 'stop'}]
            }
            if (!latest || !asked) return []
            if (now - latest.t >= NO_FIX_S * 1000) return [] // waiting for position: nothing to plan from
            if (!route) return canAsk(now) ? ask(latest.at, now) : []
            return onTick(follow, now).reroute && canAsk(now) ? ask(latest.at, now) : []
        },
        // A timeout or a lost signal is a gap: the 30 s rule says "waiting". Only a refusal ends the follow.
        error(key) { return key === 'locate.denied' ? [{type: 'stop'}] : [] },
    }
}

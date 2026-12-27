// How today's skiing goes beside the plan, measured while a route is followed.
import {NO_FIX_S, stepLength, type Follow, type RouteOk} from './follow'

/** Less than this in PAUSE_S is standing; a pause counts for PAUSE_S at most, as on the server (day/pace.py). */
const MOVED_M = 15, PAUSE_S = 60

export function createPaceMeter() {
  let anchor: {route: RouteOk; step: number; along: number; t: number} | null = null
  return {
    /** Seconds taken, and seconds at the person's usual speed, since the last fix; null when nothing was skied along
     *  the route. `usual`: the Pace.today that is in the route's times already. */
    fix(route: RouteOk, before: Follow, after: Follow, usual: number): {real: number; planned: number} | null {
      const step = route.steps[after.step]
      if (after.lastFix === null || step?.kind !== 'ski' || after.offSince !== null) { anchor = null; return null }
      if (anchor?.route !== route || anchor.step !== after.step || after.along - anchor.along > MOVED_M) {
        const fresh = anchor?.route !== route || anchor.step !== after.step
        anchor = {route, step: after.step, along: after.along, t: after.lastFix}
        if (fresh) return null
      }
      if (before.lastFix === null || before.step !== after.step || before.offSince !== null) return null
      const secs = (after.lastFix - before.lastFix) / 1000, len = stepLength(step)
      if (secs <= 0 || secs >= NO_FIX_S || len <= 0) return null
      const planned = (after.along - before.along) / len * step.time / usual
      const real = (after.lastFix - anchor.t) / 1000 > PAUSE_S ? 0 : secs
      return real || planned ? {real, planned} : null
    },
  }
}

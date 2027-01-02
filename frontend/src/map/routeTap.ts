// What a tap means while the start or the destination of a route is chosen on a zoomed-out map.
import type {LatLon} from '../route/graph'
import {linesOf, nearestOn} from './lifts'
import {TRACKS_FROM} from './tapArea'
import type {TapMap} from './tapRun'

/** Below this zoom the slopes of an area are a few px long: no tap can mean one. */
export const PICK_FROM = 10
/** A tap that can mean no slope brings the map this much nearer instead. */
export const NEARER = 3

/** What a route can go over, as the map draws it: these lines and the route's network are the same runs and lifts. */
const WAYS = ['descents-hit', 'eu-runs-hit', 'eu-covered-hit', 'lift-lines']
/** A finger, in px. On the map that area links open with, the 300 m the router allows are only 6 px. */
const FINGER = 16

/** The place on the slope or lift beside the finger while the slopes are still small, null with none there; the tapped place
 *  itself once they are large. */
export function routePoint(map: TapMap & {getZoom(): number}, {x, y}: {x: number; y: number}, at: LatLon): LatLon | null {
    if (map.getZoom() >= TRACKS_FROM) return at
    if (map.getZoom() < PICK_FROM) return null
    const layers = WAYS.filter(id => map.getLayer(id))
    if (!layers.length) return null
    const found = map.queryRenderedFeatures([[x - FINGER, y - FINGER], [x + FINGER, y + FINGER]], {layers})
    return nearestOn(found.flatMap(f => linesOf(f.geometry)), at)?.at ?? null
}

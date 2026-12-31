// Where a lift is boarded: the way to a lift leads to its bottom station, not to the place on its line that was tapped.
import {ID_LENGTH} from '../status/status'
import {edgesNear, isLift, type LatLon, type RouteGraph} from './graph'

/** A lift of the map (map/lifts.ts). */
export interface AimedLift {id: string; name: string}

/** The place is on the lift's own line; the network's lines are a little simpler. */
const NEAR_M = 50

/** The bottom station of the lift that passes there; null: the network has no such lift. One name on the map can be two
 *  sections with a middle station, under the id of the first: the section that was tapped counts. */
export function liftFoot(g: RouteGraph, {id, name}: AimedLift, at: LatLon): LatLon | null {
    const line = id.slice(0, ID_LENGTH)
    const near = edgesNear(g, at, NEAR_M).find(({edge}) => {
        const e = g.edges[edge]
        return isLift(g, edge) && !e.down && (e.name === name || !!e.lines?.includes(line))
    })
    if (!near) return null
    const [lon, lat] = g.nodes[g.edges[near.edge].from]
    return [lat, lon]
}

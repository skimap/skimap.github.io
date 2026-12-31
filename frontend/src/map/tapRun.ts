// What a tap on the Steepness view opens: a slope section, a recorded descent, an official run or a lift.
import {pickDescent} from './descents'
import {pickEstimate, type Estimate} from './estimate'
import {liftNamed, liftNear, type Lift} from './lifts'
import {pickSegment} from './segments'
import type {LatLon} from '../route/graph'

type Features = {properties: Record<string, unknown> | null; geometry?: unknown}[]
/** A box on the screen: its top left and bottom right corner, in px. */
export type Asked = [[number, number], [number, number]]
export interface TapMap { getLayer(id: string): unknown; queryRenderedFeatures(box: Asked, o: {layers: string[]}): Features }
export type Tapped = {segment: string} | {descent: number} | {estimate: Estimate} | {lift: Lift}
/** A tap on a run of the Sun view: where, and the slope there. */
export interface SunTap { at: LatLon; run: Tapped | null }

/** A finger is wider than a run: with nothing right under it, the nearest within these many px is taken. The lines that
 *  are asked (`*-hit`) are 14 to 18 px wide themselves, so a tap may be some 16 px beside the middle of a run. */
const RINGS = [0, 4, 8, 11]

/** This near to the finger, in px, an official run counts as tapped where it crosses a lift. */
const DRAWN = 4

/** `at`: the place of the tap, on a map whose lifts have a card. */
export function runAt(map: TapMap, {x, y}: {x: number; y: number}, at?: LatLon): Tapped | null {
    // The name of a lift can lie on a slope; whoever taps it means the lift.
    const named = at && liftNamed(map, {x, y}, at)
    if (named) return {lift: named}
    const ask = (pad: number, ...ids: string[]) => {
        const layers = ids.filter(id => map.getLayer(id))
        return layers.length ? map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], {layers}) : []
    }
    for (const pad of RINGS) {
        // Measured data wins: an official run is only asked for where no section or descent is.
        const segment = pickSegment(ask(pad, 'segments-hit'))
        if (segment !== null) return {segment}
        // Recorded tracks run beside and over nearly every lift: the finger is on the lift unless a slope is drawn there.
        const under = at && pad === 0 && liftNear(map, {x, y}, at, 0)
        if (under && !ask(DRAWN, 'eu-runs', 'eu-pieces', 'eu-covered').length) return {lift: under}
        const descent = pickDescent(ask(pad, 'descents-hit'))
        if (descent !== null) return {descent}
        const estimate = pickEstimate(ask(pad, 'eu-runs-hit', 'eu-covered-hit'))
        if (estimate !== null) return {estimate}
        const lift = at && liftNear(map, {x, y}, at, pad)
        if (lift) return {lift}
    }
    return null
}

/** The lift there, on a view where the slopes are not asked. */
export function liftAt(map: TapMap, point: {x: number; y: number}, at: LatLon): Lift | null {
    const named = liftNamed(map, point, at)
    if (named) return named
    for (const pad of RINGS) {
        const lift = liftNear(map, point, at, pad)
        if (lift) return lift
    }
    return null
}

/** The slope of a tapped run of the Sun view. Where slopes meet, the one of the run's own name is taken, not the one that
 *  happens to lie on top; `name` can have the number in front ("8a · Sonnenkarpiste 1"). */
export function runUnder(map: TapMap, {x, y}: {x: number; y: number}, name: string | null): Tapped | null {
    const layers = ['eu-runs-hit', 'eu-covered-hit'].filter(id => map.getLayer(id)), parts = name?.split(' · ') ?? []
    if (layers.length && parts.length) for (const pad of RINGS) {
        const all = map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], {layers})
        const mine = ({properties}: Features[0]) => properties?.name === name || parts.includes(String(properties?.name))
        // A run's end can lie in the section of the slope that it meets: a stretch with a section of its own comes first.
        const others = new Set(all.filter(f => !mine(f)).map(f => f.properties?.seg)), own = all.filter(mine)
        const estimate = pickEstimate(own.filter(f => !others.has(f.properties?.seg))) ?? pickEstimate(own)
        if (estimate !== null) return {estimate}
    }
    return runAt(map, {x, y})
}

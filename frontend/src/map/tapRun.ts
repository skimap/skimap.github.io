// What a tap on the Steepness view opens: a slope section, a recorded descent or an official run.
import {pickDescent} from './descents'
import {pickEstimate, type Estimate} from './estimate'
import {pickSegment} from './segments'

type Features = {properties: Record<string, unknown> | null}[]
/** A box on the screen: its top left and bottom right corner, in px. */
export type Asked = [[number, number], [number, number]]
export interface TapMap { getLayer(id: string): unknown; queryRenderedFeatures(box: Asked, o: {layers: string[]}): Features }
export type Tapped = {segment: string} | {descent: number} | {estimate: Estimate}

/** A finger is wider than a run: with nothing right under it, the nearest within these many px is taken. The lines that
 *  are asked (`*-hit`) are 14 to 18 px wide themselves, so a tap may be some 16 px beside the middle of a run. */
const RINGS = [0, 4, 8, 11]

export function runAt(map: TapMap, {x, y}: {x: number; y: number}): Tapped | null {
    const ask = (pad: number, ...ids: string[]) => {
        const layers = ids.filter(id => map.getLayer(id))
        return layers.length ? map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], {layers}) : []
    }
    for (const pad of RINGS) {
        // Measured data wins: an official run is only asked for where no section or descent is.
        const segment = pickSegment(ask(pad, 'segments-hit'))
        if (segment !== null) return {segment}
        const descent = pickDescent(ask(pad, 'descents-hit'))
        if (descent !== null) return {descent}
        const estimate = pickEstimate(ask(pad, 'eu-runs-hit', 'eu-covered-hit'))
        if (estimate !== null) return {estimate}
    }
    return null
}

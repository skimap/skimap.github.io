// The lift under a tap, from the lines and names that the map draws (map/names.ts).
import type {TapMap} from './tapRun'
import type {LatLon} from '../route/graph'

/** `at`: the place on its line that is nearest to the tap. */
export interface Lift { id: string; name: string; at: LatLon }

type LonLat = [number, number]
type Point = {x: number; y: number}

/** The lines of a feature's shape; none for any other shape. */
export const linesOf = (g: unknown): LonLat[][] => {
    const {type, coordinates} = (g ?? {}) as {type?: string; coordinates?: unknown}
    return type === 'LineString' ? [coordinates as LonLat[]] : type === 'MultiLineString' ? coordinates as LonLat[][] : []
}

/** The nearest place of some lines, and how far it is, in degrees of latitude. */
export function nearestOn(lines: LonLat[][], [lat, lon]: LatLon): {at: LatLon; far: number} | null {
    const k = Math.cos(lat * Math.PI / 180)
    let best: {at: LatLon; far: number} | null = null
    for (const line of lines) for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]]
        const dx = (b[0] - a[0]) * k, dy = b[1] - a[1], long = dx * dx + dy * dy
        const share = long === 0 ? 0 : Math.min(1, Math.max(0, ((lon - a[0]) * k * dx + (lat - a[1]) * dy) / long))
        const at: LatLon = [a[1] + share * (b[1] - a[1]), a[0] + share * (b[0] - a[0])]
        const far = Math.hypot((at[1] - lon) * k, at[0] - lat)
        if (!best || far < best.far) best = {at, far}
    }
    return best
}

/** The nearest of the features that have all a card needs. */
export function pickLift(features: {properties: Record<string, unknown> | null; geometry?: unknown}[], tap: LatLon): Lift | null {
    let best: Lift | null = null, least = Infinity
    for (const {properties: p, geometry} of features) {
        if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !p.name) continue
        const near = nearestOn(linesOf(geometry), tap)
        if (near && near.far < least) { best = {id: p.id, name: p.name, at: near.at}; least = near.far }
    }
    return best
}

/** The line is 1 to 3 px wide: with this much more on each side it is as wide as the invisible lines of the slopes. */
const WIDER = 7

const ask = (map: TapMap, {x, y}: Point, pad: number, layer: string) =>
    map.getLayer(layer) ? map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], {layers: [layer]}) : []

/** The lift whose name is right under the finger. */
export const liftNamed = (map: TapMap, point: Point, tap: LatLon): Lift | null => pickLift(ask(map, point, 0, 'lift-names'), tap)

/** The lift whose line passes within `pad` px of the finger. */
export const liftNear = (map: TapMap, point: Point, tap: LatLon, pad: number): Lift | null => pickLift(ask(map, point, pad + WIDER, 'lift-lines'), tap)

/** A mouse over a lift. */
export const overLift = (map: TapMap, point: Point): boolean => ask(map, point, 0, 'lift-names').length > 0 || ask(map, point, WIDER, 'lift-lines').length > 0

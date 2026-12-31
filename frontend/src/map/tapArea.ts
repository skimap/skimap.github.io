// What a tap on the zoomed-out map opens: a ski area, by its circle, its name or the circle of a group.
import type {Geometry, Point} from 'geojson'
import type {Asked} from './tapRun'

/** From this zoom on a tap opens slopes, tracks and lifts. Below it they are thin lines close together, and a tap means
 *  the ski area: its circle fades out up to here (style.ts). */
export const TRACKS_FROM = 12

/** The circles are smaller than a finger: a tap this many px beside one still means it. */
const PAD = 10

const CIRCLES = ['ski-areas-clusters', 'ski-areas-points']
const ALL = [...CIRCLES, 'ski-areas-names', 'resort-names']

export interface AreaFeature { layer: {id: string}; properties: Record<string, unknown> | null; geometry: Geometry }
export interface AreaMap {
    queryRenderedFeatures(box: Asked, o: {layers: string[]}): AreaFeature[]
    project(at: [number, number]): {x: number; y: number}
}

export const placeOf = (f: AreaFeature) => (f.geometry as Point).coordinates as [number, number]
export const isGroup = (f: AreaFeature) => f.layer.id === 'ski-areas-clusters'

/** The area right under the finger, else the nearest circle beside it. */
export function areaAt(map: AreaMap, {x, y}: {x: number; y: number}): AreaFeature | null {
    const far = (f: AreaFeature) => { const p = map.project(placeOf(f)); return Math.hypot(p.x - x, p.y - y) }
    const ask = (pad: number, layers: string[]) => map.queryRenderedFeatures([[x - pad, y - pad], [x + pad, y + pad]], {layers})
    for (const found of [ask(0, ALL), ask(PAD, CIRCLES)])
        if (found.length) return found.map(f => ({f, far: far(f)})).reduce((a, b) => b.far < a.far ? b : a).f
    return null
}

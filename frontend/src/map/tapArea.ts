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

/** Two areas side by side fill the screen from further away than this: nearer, their surroundings would be lost. */
export const groupZoom = (zoom: number) => Math.min(zoom, TRACKS_FROM)

/** Room round the areas of a tapped group: for the search field or the route window's card and panel, and the bar at the bottom. */
export function groupPadding(screen: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>, doc: Document = document) {
    const edge = (selector: string, side: 'bottom' | 'right') => doc.querySelector(selector)?.getBoundingClientRect()[side] ?? 0
    const {clientWidth: w, clientHeight: h} = screen
    const top = Math.max(90, edge('[data-testid="route-card"]', 'bottom') + 30), left = Math.max(40, edge('aside[role="dialog"]', 'right') + 30)
    return {top: Math.min(top, h * 0.45), bottom: Math.min(100, h * 0.2), left: left + 200 < w ? left : 40, right: 40}
}

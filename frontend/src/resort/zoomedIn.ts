// Which ski area the map is zoomed into, so that its line (StatusLine.tsx) comes by itself. The areas and the points of
// their runs are handed in: the rule does not know where a list comes from.
import type {Resort} from './resorts'

type LonLat = [number, number]

export interface Candidate<T> { area: T; /** On its runs. */ points: LonLat[] }
export interface MapPlace { zoom: number; center: LonLat }

/** The map's width on a phone, in px. The rule is the same on a laptop, which sees more around the area. */
const PHONE_PX = 375
/** From this zoom on every area counts as zoomed into: a phone shows about 5 km across. */
const CLOSE_ZOOM = 12
/** Further out than this no area counts, however wide it is; below it the list of areas need not be loaded. */
export const FAR_ZOOM = 10
/** An area fills the phone's width when it takes this much of it: somebody looking at the whole of it leaves an edge. */
const FILLS = 0.8
/** How far the nearest run may be from the middle of the map: this many km, or this part of a phone's width. */
const NEAR_KM = 2, NEAR_WIDTH = 0.25
/** The area that is shown already stays a little longer, so that its line does not blink at the edge of the rule. */
const STAY = {zoom: 0.4, near: 1.5}

const KM_PER_DEG = 111.2
const cos = (lat: number) => Math.cos(lat * Math.PI / 180)
/** How many degrees of longitude a phone shows across. */
const phoneDeg = (zoom: number) => PHONE_PX * 360 / (512 * 2 ** zoom)

const kmFrom = ([lon, lat]: LonLat) => {
    const k = cos(lat)
    return ([x, y]: LonLat) => Math.hypot((x - lon) * k, y - lat) * KM_PER_DEG
}

/** The zoom from which an area with these runs counts as zoomed into. */
export function zoomFor(points: LonLat[]): number {
    const lons = points.map(p => p[0])
    const wide = Math.max(...lons) - Math.min(...lons)
    if (wide <= 0) return CLOSE_ZOOM
    return Math.min(CLOSE_ZOOM, Math.max(FAR_ZOOM, Math.log2(PHONE_PX * 360 * FILLS / (512 * wide))))
}

/** How near the nearest of the points is to the middle of the map, in km. */
const nearest = (points: LonLat[], center: LonLat) => Math.min(...points.map(kmFrom(center)))

const nearKm = ({zoom, center}: MapPlace) => Math.max(NEAR_KM, NEAR_WIDTH * phoneDeg(zoom) * cos(center[1]) * KM_PER_DEG)

/** Whether the middle of the map is at an area with these runs. */
export const isAt = (points: LonLat[], place: MapPlace): boolean => nearest(points, place.center) <= nearKm(place)

/** The area with the run nearest to the middle of the map. */
export function nearestOf<T>(all: Candidate<T>[], center: LonLat): Candidate<T> | null {
    let best: Candidate<T> | null = null, km = Infinity
    for (const c of all) {
        const d = nearest(c.points, center)
        if (d < km) { best = c; km = d }
    }
    return best
}

/** The area the map is zoomed into: the one with the run nearest to the middle of the map. Boxes would not do, because
 *  those of neighbours overlap. `now`: the area that is shown already. */
export function zoomedInto<T>(all: Candidate<T>[], place: MapPlace, now?: T | null): T | null {
    const best = nearestOf(all, place.center)
    if (!best) return null
    const km = nearest(best.points, place.center), stays = best.area === now
    return place.zoom >= zoomFor(best.points) - (stays ? STAY.zoom : 0) && km <= nearKm(place) * (stays ? STAY.near : 1) ? best.area : null
}

export const pointsOf = (r: Pick<Resort, 'runs' | 'missing'>): LonLat[] => [...r.runs, ...r.missing ?? []].map(run => run.c)

/** The areas with a page. A lift pass over many of them is no place to zoom into. */
export const candidates = (list: Resort[]): Candidate<Resort>[] =>
    list.filter(r => !r.pass).map(area => ({area, points: pointsOf(area)})).filter(c => c.points.length > 0)

// The page of a ski area (/t/<name>, tools/area_pages.py) says where the area is, so the map starts there. Without it the
// map would first draw all of Europe, and only go to the area once the list of areas has arrived.
import type maplibregl from 'maplibre-gl'
import {areaOf, type EuArea} from '../map/euAreas'
import type {Resort} from './resorts'
import {AREA_ZOOM, fitPadding, RUN_ZOOM} from './useResort'

/** `box`: west, south, east, north. `row`: the area's row of areas.json when nobody has recorded it; only its middle is
 *  known then, and the box is that point. */
export interface PageArea { box: Resort['box']; row?: EuArea }

/** What the page says of the area in its address. Null on any other page, also on the one that the service worker
 *  answers with. */
export function pageArea(slug: string): PageArea | null {
    let json: {box?: unknown} | null
    try { json = JSON.parse(document.querySelector<HTMLMetaElement>('meta[name="skimap:area"]')?.content ?? 'null') } catch { return null }
    const row = areaOf(json)
    if (row) return row.slug === slug ? {box: [row.lon, row.lat, row.lon, row.lat], row} : null
    const box = json?.box
    if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return null
    const [w, s, e, n] = box as Resort['box']
    return w >= -180 && w <= e && e <= 180 && s >= -85 && s <= n && n <= 85 ? {box: [w, s, e, n]} : null
}

/** The map's first view: where opening the area's card takes it (fitBox in useResort.ts), so it need not move again. */
export function startAt([w, s, e, n]: Resort['box'], width: number, height: number, wide: boolean) {
    return {
        bounds: [[w, s], [e, n]], fitBoundsOptions: {padding: fitPadding(width, height, wide), maxZoom: w === e && s === n ? AREA_ZOOM : RUN_ZOOM},
    } satisfies Partial<maplibregl.MapOptions>
}

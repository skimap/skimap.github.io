// The huts, bars and toilets beside the slopes, from huts.json (tools/huts.py): how they are read, drawn and tapped.
import type {FeatureCollection, Point} from 'geojson'
import type {ExpressionSpecification, FilterSpecification, LayerSpecification, SymbolLayerSpecification} from 'maplibre-gl'
import {fetchJson} from '../fetchTimeout'
import type {StringKey} from '../i18n'
import {NAME_HALO_COLOR} from '../legend'
import type {LatLon} from '../route/graph'

/** r: a hut or restaurant, b: a bar, t: toilets. */
export type HutKind = 'r' | 'b' | 't'
/** Hours in OpenStreetMap's notation (map/hours.ts), website and phone, each only where it is known (tools/hut_info.py). */
export type HutInfo = {h?: string; w?: string; p?: string}
export interface Hut extends HutInfo { at: LatLon; kind: HutKind; name: string | null }
export type HutFeatures = FeatureCollection<Point, {k: HutKind; name?: string} & HutInfo>

export const HUT_LABEL = {r: 'hut.r', b: 'hut.b', t: 'hut.t'} as const satisfies Record<HutKind, StringKey>

export const HUTS_STORAGE_KEY = 'skimap.huts'
/** The stored choice; on unless it was switched off. */
export const storedHuts = (raw: string | null): boolean => raw !== 'off'
export const hutsValue = (on: boolean): string => on ? 'on' : 'off'

/** The zooms (as MapLibre counts them) that draw the places, and that write their names. */
export const HUTS_FROM = 13
const HUT_NAMES_FROM = 14.5

const isKind = (k: unknown): k is HutKind => k === 'r' || k === 'b' || k === 't'

/** The parts of `v` that can be shown and followed. */
function infoOf(v: unknown): HutInfo {
    const {h, w, p} = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    return {
        ...(typeof h === 'string' && h ? {h} : {}),
        ...(typeof w === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(w) ? {w} : {}),
        ...(typeof p === 'string' && /^\+?[\d\s().-]+$/.test(p) ? {p} : {}),
    }
}

/** Rows of an unknown kind or without a place are left out. */
export function parseHuts(json: unknown): Hut[] {
    const doc = json as {format?: unknown; huts?: unknown} | null
    if (doc?.format !== 1 || !Array.isArray(doc.huts)) throw new Error('huts.json: not a list of places')
    return (doc.huts as unknown[]).flatMap(row => {
        if (!Array.isArray(row)) return []
        const [lat, lon, kind, name, info] = row as unknown[]
        return typeof lat === 'number' && typeof lon === 'number' && isKind(kind)
            ? [{at: [lat, lon] as LatLon, kind, name: typeof name === 'string' && name ? name : null, ...infoOf(info)}] : []
    })
}

const cache = new Map<string, Promise<Hut[]>>()

/** Loads once per address; a failed load is forgotten, so that the next call tries again. */
export function loadHuts(url: string, fetchFn: typeof fetch = fetch): Promise<Hut[]> {
    let p = cache.get(url)
    if (!p) {
        p = fetchJson(url, 20_000, {}, fetchFn).then(parseHuts)
        cache.set(url, p)
        p.catch(() => cache.delete(url))
    }
    return p
}

export const NO_HUTS: HutFeatures = {type: 'FeatureCollection', features: []}

export function hutFeatures(huts: Hut[]): HutFeatures {
    return {
        type: 'FeatureCollection',
        features: huts.map(({at: [lat, lon], kind, name, ...info}) => ({
            type: 'Feature', properties: {k: kind, ...(name ? {name} : {}), ...info}, geometry: {type: 'Point', coordinates: [lon, lat]},
        })),
    }
}

/** `light`: the view has the light map under it. Where places crowd, the ones to eat at go before the toilets. */
export function hutLayer(shown: boolean, light: boolean): SymbolLayerSpecification {
    return {
        id: 'huts', type: 'symbol', source: 'huts', minzoom: HUTS_FROM,
        layout: {
            visibility: shown ? 'visible' : 'none',
            'icon-image': ['concat', 'hut-', ['get', 'k']],
            'icon-size': ['interpolate', ['linear'], ['zoom'], HUTS_FROM, 0.7, 15, 0.9, 17, 1.1],
            'symbol-sort-key': ['match', ['get', 'k'], 'r', 0, 'b', 1, 2],
            'text-field': ['step', ['zoom'], '', HUT_NAMES_FROM, ['coalesce', ['get', 'name'], '']],
            'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-max-width': 8, 'text-optional': true,
            'text-anchor': 'top', 'text-offset': [0, 1.05],
        },
        paint: {
            'text-color': light ? '#7a3d00' : '#ffd9ad', 'text-halo-color': light ? NAME_HALO_COLOR : '#141a26', 'text-halo-width': 1.5,
        },
    }
}

const BASEMAP_KINDS = ['alpine_hut', 'restaurant', 'cafe', 'fast_food', 'food_court', 'biergarten', 'bar', 'pub', 'toilets']
/** The layers that the switch shows and hides. */
export const HUT_LAYERS = ['pois-huts', 'huts']

/** The basemap's layer of places in two: those that the switch hides, and the others. */
export function splitPlaces(pois: LayerSpecification, shown: boolean): LayerSpecification[] {
    if (pois.type !== 'symbol') return [pois]
    const own: ExpressionSpecification = ['in', ['get', 'kind'], ['literal', BASEMAP_KINDS]]
    const both = (f: ExpressionSpecification) => (pois.filter ? ['all', pois.filter, f] : f) as FilterSpecification
    return [
        {...pois, filter: both(['!', own])},
        {...pois, id: 'pois-huts', filter: both(own), layout: {...pois.layout, visibility: shown ? 'visible' : 'none'}},
    ]
}

/** The tapped place among the drawn ones: the nearest to the finger. */
export function pickHut(features: {properties: Record<string, unknown> | null; geometry: unknown}[], near: LatLon): Hut | null {
    let best: Hut | null = null, least = Infinity
    for (const f of features) {
        const k = f.properties?.k, name = f.properties?.name
        const g = f.geometry as {type?: string; coordinates?: number[]}
        if (!isKind(k) || g.type !== 'Point' || !g.coordinates) continue
        const [lon, lat] = g.coordinates
        const d = Math.hypot((lon - near[1]) * Math.cos(near[0] * Math.PI / 180), lat - near[0])
        if (d < least) { least = d; best = {at: [lat, lon], kind: k, name: typeof name === 'string' ? name : null, ...infoOf(f.properties)} }
    }
    return best
}

const SAME_DEG = 0.00005 // about 5 m: a tapped place comes from the drawn map, a little rounded

/** The place at a point that was picked as one. */
export const hutAt = (huts: Hut[], at: LatLon): Hut | undefined =>
    huts.find(h => Math.abs(h.at[0] - at[0]) < SAME_DEG && Math.abs(h.at[1] - at[1]) < SAME_DEG)

const ICON_PX = 52 // drawn at two pixels per point: 26 points on the screen
const ICON_COLOR: Record<HutKind, string> = {r: '#c2570c', b: '#8a3ab9', t: '#1f5fae'}

/** The picture named hut-<kind>: a white sign in a coloured disc. Null for any other name, or where there is no canvas. */
export function hutIcon(name: string): ImageData | null {
    const kind = /^hut-(.)$/.exec(name)?.[1]
    if (!isKind(kind) || typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = ICON_PX
    const c = canvas.getContext('2d')
    if (!c) return null
    const mid = ICON_PX / 2
    c.beginPath(); c.arc(mid, mid, mid - 1, 0, 2 * Math.PI); c.fillStyle = '#ffffff'; c.fill()
    c.beginPath(); c.arc(mid, mid, mid - 4, 0, 2 * Math.PI); c.fillStyle = ICON_COLOR[kind]; c.fill()
    c.strokeStyle = c.fillStyle = '#ffffff'
    c.lineWidth = 3.2; c.lineCap = c.lineJoin = 'round'
    if (kind === 't') {
        c.font = '700 19px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
        c.textAlign = 'center'; c.textBaseline = 'middle'
        c.fillText('WC', mid, mid + 1)
    } else if (kind === 'b') { // a mug
        c.fillRect(16, 17, 14, 19)
        c.stroke(new Path2D('M30 21h3a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4h-3'))
    } else { // a fork and a knife
        c.stroke(new Path2D('M15.5 14v7a4 4 0 0 0 8 0v-7M19.5 14v24M33 38V14c-3.5 2-5 6-5 11h5'))
    }
    return c.getImageData(0, 0, ICON_PX, ICON_PX)
}

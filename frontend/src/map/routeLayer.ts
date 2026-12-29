// Drawing a planned route and its start/end markers on the map. The sources are `route` and `pins`.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {Feature, FeatureCollection, LineString, Point} from 'geojson'
import {GRADE_LIMIT, type LatLon, type RouteResult, type Step} from '../route/graph'
import {canGrow, growLines, type GrowLine, type LonLat} from './growLine'
import {GRADE_COLORS} from './segments'
import {FADE_MS} from '../ui/spring'

const UNKNOWN_GRADE = '#6b7280'
const LIFT_COLOR = '#141a26'
const PIN_COLOR = '#1d73d8'
const WIDTH = 6
const CASING_WIDTH = 10
/** In line widths, as MapLibre counts them. */
const LIFT_DASH = [2, 1.2]
const WALK_DASH = [0.1, 2]
/** The ways that are not chosen: there to compare, not to follow. */
const OTHER_COLOR = '#7b8494'
/** An avoided place and the stretch it closes. */
const AVOID_COLOR = '#c62828'
/** The lines of the other ways as wide as a finger. */
export const OTHER_HIT = 'route-other-hit'
/** The cross in the middle of the map while a place is chosen: white under the dark, to show on snow, forest and every slope colour. */
export const CROSS = [{stroke: '#fff', width: 6}, {stroke: '#141a26', width: 2.5}]
const LINE_LAYERS = ['route-casing', 'route-ski', 'route-lift', 'route-walk']
const GROW_MS = 900

/** 0 blue, 1 red, 2 black: the site's grade limits. */
export function gradeOf(max: number): 0 | 1 | 2 {
    return max <= GRADE_LIMIT.blue ? 0 : max <= GRADE_LIMIT.red ? 1 : 2
}

/** The colour of a ski step by its typical grade %, grey when unknown; other steps have none. */
export function stepColor(s: Pick<Step, 'kind' | 'grade'>): string {
    return s.kind === 'ski' && s.grade !== null ? GRADE_COLORS[gradeOf(s.grade)] : UNKNOWN_GRADE
}

/** One line feature per step: `kind`, `grade` (0..2 for a ski step with a steepness, else null), `color`. */
export function routeFeatures(r: RouteResult | null): FeatureCollection<LineString> {
    const features: Feature<LineString>[] = r && r.ok ? r.steps.map(s => ({
        type: 'Feature',
        properties: {kind: s.kind, grade: s.kind === 'ski' && s.grade !== null ? gradeOf(s.grade) : null, color: stepColor(s)},
        geometry: {type: 'LineString', coordinates: s.coords},
    })) : []
    return {type: 'FeatureCollection', features}
}

/** stop: a place on the way; avoid: a place to keep away from; without a kind it is an end of the way, or a dropped pin. */
export interface Pin {at: LatLon; label: string | null; kind?: 'stop' | 'avoid'}

function pinFeatures(pins: Pin[]): FeatureCollection<Point> {
    return {
        type: 'FeatureCollection',
        features: pins.map(p => ({
            type: 'Feature', properties: {label: p.label ?? '', kind: p.kind ?? 'end'},
            geometry: {type: 'Point', coordinates: [p.at[1], p.at[0]]},
        })),
    }
}

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}

/** What the map shows of a route now. The layers are `hidden` while the line draws itself; `stop` takes that drawing off,
 *  also in the moment it still covers the layers. */
interface Drawn { result: RouteResult | null; ends?: LonLat[]; hidden: boolean; stop: (() => void) | null }
const drawn = new WeakMap<maplibregl.Map, Drawn>()
/** Other ways are drawn beside it; the first ones fade in. */
const hadOthers = new WeakSet<maplibregl.Map>()

const inPx = (dash: number[]) => dash.map(d => Math.round(d * WIDTH * 10) / 10)

/** The steps as they grow, looking like the map's own layers below. */
function growSteps(r: RouteResult | null): GrowLine[] {
    return r && r.ok ? r.steps.map(s => ({
        coords: s.coords as LonLat[],
        color: s.kind === 'lift' ? LIFT_COLOR : stepColor(s),
        ...(s.kind === 'lift' ? {dash: inPx(LIFT_DASH)} : s.kind === 'walk' ? {dash: inPx(WALK_DASH), round: true} : {}),
    })) : []
}

function seen(map: maplibregl.Map, yes: boolean) {
    for (const id of LINE_LAYERS) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', yes ? 1 : 0)
}

const stop = (yes: string, no: string) => ['match', ['get', 'kind'], 'stop', yes, no] as unknown as maplibregl.ExpressionSpecification

const AVOID_ICON = 'pin-avoid', ICON_PX = 60 // drawn at two pixels per point
/** The mark of an avoided place, as the road sign for "no entry". Null for any other name, or where there is no canvas. */
export function avoidIcon(name: string): ImageData | null {
    const c = name === AVOID_ICON && typeof document !== 'undefined' ? document.createElement('canvas') : null
    if (c) c.width = c.height = ICON_PX
    const ctx = c?.getContext('2d')
    if (!ctx) return null
    const mid = ICON_PX / 2
    for (const [r, colour] of [[mid - 1, '#ffffff'], [mid - 7, AVOID_COLOR]] as const) {
        ctx.beginPath(); ctx.arc(mid, mid, r, 0, 2 * Math.PI); ctx.fillStyle = colour; ctx.fill()
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(mid - 13, mid - 4, 26, 8)
    return ctx.getImageData(0, 0, ICON_PX, ICON_PX)
}

/** The sources and layers, added once and kept above the map's own layers. */
function ensure(map: maplibregl.Map) {
    if (map.getSource('route')) return
    map.addSource('route', {type: 'geojson', data: EMPTY})
    map.addSource('pins', {type: 'geojson', data: EMPTY})
    map.addSource('route-other', {type: 'geojson', data: EMPTY})
    map.addSource('route-avoid', {type: 'geojson', data: EMPTY})
    const cap = {'line-cap': 'butt' as const, 'line-join': 'round' as const}
    const opacity = {'line-opacity': drawn.get(map)?.hidden ? 0 : 1, 'line-opacity-transition': {duration: 0}}
    const round = {'line-cap': 'round' as const, 'line-join': 'round' as const}
    map.addLayer({id: 'route-other-casing', type: 'line', source: 'route-other', layout: round, paint: {'line-color': '#ffffff', 'line-width': 9}})
    map.addLayer({id: 'route-other', type: 'line', source: 'route-other', layout: round, paint: {'line-color': OTHER_COLOR, 'line-width': 5}})
    map.addLayer({id: OTHER_HIT, type: 'line', source: 'route-other', layout: round, paint: {'line-color': OTHER_COLOR, 'line-width': 28, 'line-opacity': 0}})
    map.addLayer({id: 'route-avoid-casing', type: 'line', source: 'route-avoid', layout: round, paint: {'line-color': '#ffffff', 'line-width': 8}})
    map.addLayer({id: 'route-avoid', type: 'line', source: 'route-avoid', layout: cap, paint: {'line-color': AVOID_COLOR, 'line-width': 5, 'line-dasharray': [0.8, 0.7]}})
    map.addLayer({id: 'route-casing', type: 'line', source: 'route', layout: {...cap, 'line-cap': 'round'},
        paint: {'line-color': '#ffffff', 'line-width': CASING_WIDTH, ...opacity}})
    map.addLayer({id: 'route-ski', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'ski'], layout: cap,
        paint: {'line-color': ['get', 'color'], 'line-width': WIDTH, ...opacity}})
    map.addLayer({id: 'route-lift', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'lift'], layout: cap,
        paint: {'line-color': LIFT_COLOR, 'line-width': WIDTH, 'line-dasharray': LIFT_DASH, ...opacity}})
    map.addLayer({id: 'route-walk', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'walk'],
        layout: {...cap, 'line-cap': 'round'},
        paint: {'line-color': UNKNOWN_GRADE, 'line-width': WIDTH, 'line-dasharray': WALK_DASH, ...opacity}})
    map.addLayer({id: 'pins-circle', type: 'circle', source: 'pins',
        filter: ['!=', ['get', 'kind'], 'avoid'],
        paint: {'circle-radius': 11, 'circle-color': stop('#ffffff', PIN_COLOR), 'circle-stroke-color': stop(PIN_COLOR, '#ffffff'), 'circle-stroke-width': 3}})
    map.addLayer({id: 'pins-label', type: 'symbol', source: 'pins',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-allow-overlap': true, 'text-ignore-placement': true,
            'icon-image': ['match', ['get', 'kind'], 'avoid', AVOID_ICON, ''], 'icon-allow-overlap': true, 'icon-ignore-placement': true},
        paint: {'text-color': stop(PIN_COLOR, '#ffffff')}})
}

/** Draws the route (ski steps by grade colour, lifts dashed, walks dotted); null clears it. With `ends` (the places of
 *  A and B, whose markers stay on top) a new route draws itself from A to B. `others`: the ways to compare it with,
 *  grey under it. */
export function setRoute(map: maplibregl.Map, result: RouteResult | null, ends?: LonLat[], others: RouteResult[] = []) {
    if (!result && !map.getSource('route')) return
    ensure(map)
    const was = drawn.get(map)
    const now: Drawn = was && was.result === result ? was : {result, ends, hidden: false, stop: null}
    if (now !== was) {
        was?.stop?.()
        drawn.set(map, now)
        const lines = growSteps(result), before = growSteps(was?.result ?? null)
        const goes = !lines.length && before.length > 0 && !was?.hidden // cleared: it fades
        const grows = (goes || (!!ends && lines.length > 0)) && canGrow()
        now.hidden = grows
        seen(map, !grows)
        if (grows) now.stop = growLines(map, {
            lines, before, markers: goes ? was?.ends : ends, width: WIDTH, casing: CASING_WIDTH, ms: goes ? FADE_MS : GROW_MS,
            ready: () => !!map.getSource('route') && map.isSourceLoaded('route'),
            done: () => { now.hidden = false; seen(map, true) },
            over: () => { now.stop = null },
        })
    }
    (map.getSource('route') as GeoJSONSource).setData(routeFeatures(result));
    const beside = result ? others : []
    if (beside.length && !hadOthers.has(map) && canGrow()) for (const id of ['route-other-casing', 'route-other']) {
        for (const [ms, opacity] of [[0, 0], [FADE_MS, 1]]) {
            map.setPaintProperty(id, 'line-opacity-transition', {duration: ms, delay: 0})
            map.setPaintProperty(id, 'line-opacity', opacity)
        }
    }
    if (beside.length) hadOthers.add(map); else hadOthers.delete(map);
    (map.getSource('route-other') as GeoJSONSource).setData({type: 'FeatureCollection', features: beside.flatMap((o, way) =>
        routeFeatures(o).features.map(f => ({...f, properties: {way}})))})
}

/** Draws the stretches that the avoided places close. */
export function setAvoided(map: maplibregl.Map, lines: LonLat[][]) {
    if (!lines.length && !map.getSource('route-avoid')) return
    ensure(map);
    (map.getSource('route-avoid') as GeoJSONSource).setData({type: 'Feature', properties: {}, geometry: {type: 'MultiLineString', coordinates: lines}})
}

const PIN_OPACITY = [['pins-circle', 'circle-opacity'], ['pins-circle', 'circle-stroke-opacity'], ['pins-label', 'text-opacity'], ['pins-label', 'icon-opacity']] as const
const pinsGo = new WeakMap<maplibregl.Map, ReturnType<typeof setTimeout>>()

function pinsSeen(map: maplibregl.Map, yes: boolean) {
    for (const [id, property] of PIN_OPACITY) if (map.getLayer(id)) {
        map.setPaintProperty(id, `${property}-transition`, {duration: yes ? 0 : FADE_MS, delay: 0})
        map.setPaintProperty(id, property, yes ? 1 : 0)
    }
}

/** Draws the markers; an empty list clears them, and they fade with the line. */
export function setPins(map: maplibregl.Map, pins: Pin[]) {
    if (!pins.length && !map.getSource('pins')) return
    ensure(map)
    const put = () => (map.getSource('pins') as GeoJSONSource | undefined)?.setData(pinFeatures(pins))
    const going = pinsGo.get(map)
    if (going !== undefined) {
        if (!pins.length) return
        clearTimeout(going)
        pinsGo.delete(map)
        pinsSeen(map, true)
    }
    if (pins.length || !canGrow()) { put(); return }
    pinsSeen(map, false)
    pinsGo.set(map, setTimeout(() => { pinsGo.delete(map); put(); pinsSeen(map, true) }, FADE_MS))
}

const MARKER_COLOR = '#d9480f'

/** The marker of a dropped or shared pin: its own source, so the route's A and B never replace it. */
function ensureMarker(map: maplibregl.Map) {
    if (map.getSource('marker')) return
    map.addSource('marker', {type: 'geojson', data: EMPTY})
    map.addLayer({id: 'marker-circle', type: 'circle', source: 'marker',
        paint: {'circle-radius': 9, 'circle-color': MARKER_COLOR, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3}})
    map.addLayer({id: 'marker-label', type: 'symbol', source: 'marker',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-anchor': 'left',
            'text-offset': [1.1, 0], 'text-max-width': 12, 'text-allow-overlap': true},
        paint: {'text-color': '#141a26', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6}})
}

/** Draws one pin with its label beside it (text only); null clears it. Throws while the style is loading. */
export function setMarker(map: maplibregl.Map, pin: {at: LatLon; label: string | null} | null) {
    if (!pin && !map.getSource('marker')) return
    ensureMarker(map);
    (map.getSource('marker') as GeoJSONSource).setData(pinFeatures(pin ? [pin] : []))
}

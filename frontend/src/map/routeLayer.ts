// Drawing a planned route and its start/end markers on the map. The sources are `route` and `pins`.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {Feature, FeatureCollection, LineString, Point} from 'geojson'
import {GRADE_LIMIT, type LatLon, type RouteResult, type Step} from '../route/graph'
import {GRADE_COLORS} from './segments'

const UNKNOWN_GRADE = '#6b7280'
const LIFT_COLOR = '#141a26'
const PIN_COLOR = '#1d73d8'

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

function pinFeatures(pins: {at: LatLon; label: string | null}[]): FeatureCollection<Point> {
    return {
        type: 'FeatureCollection',
        features: pins.map(p => ({
            type: 'Feature', properties: {label: p.label ?? ''},
            geometry: {type: 'Point', coordinates: [p.at[1], p.at[0]]},
        })),
    }
}

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}

/** The sources and layers, added once and kept above the map's own layers. */
function ensure(map: maplibregl.Map) {
    if (map.getSource('route')) return
    map.addSource('route', {type: 'geojson', data: EMPTY})
    map.addSource('pins', {type: 'geojson', data: EMPTY})
    const cap = {'line-cap': 'butt' as const, 'line-join': 'round' as const}
    map.addLayer({id: 'route-casing', type: 'line', source: 'route', layout: {...cap, 'line-cap': 'round'},
        paint: {'line-color': '#ffffff', 'line-width': 10}})
    map.addLayer({id: 'route-ski', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'ski'], layout: cap,
        paint: {'line-color': ['get', 'color'], 'line-width': 6}})
    map.addLayer({id: 'route-lift', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'lift'], layout: cap,
        paint: {'line-color': LIFT_COLOR, 'line-width': 6, 'line-dasharray': [2, 1.2]}})
    map.addLayer({id: 'route-walk', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'walk'],
        layout: {...cap, 'line-cap': 'round'},
        paint: {'line-color': UNKNOWN_GRADE, 'line-width': 6, 'line-dasharray': [0.1, 2]}})
    map.addLayer({id: 'pins-circle', type: 'circle', source: 'pins',
        paint: {'circle-radius': 11, 'circle-color': PIN_COLOR, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3}})
    map.addLayer({id: 'pins-label', type: 'symbol', source: 'pins',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-allow-overlap': true},
        paint: {'text-color': '#ffffff'}})
}

/** Draws the route (ski steps by grade colour, lifts dashed, walks dotted); null clears it. */
export function setRoute(map: maplibregl.Map, result: RouteResult | null) {
    if (!result && !map.getSource('route')) return
    ensure(map);
    (map.getSource('route') as GeoJSONSource).setData(routeFeatures(result))
}

/** Draws the markers; an empty list clears them. */
export function setPins(map: maplibregl.Map, pins: {at: LatLon; label: string | null}[]) {
    if (!pins.length && !map.getSource('pins')) return
    ensure(map);
    (map.getSource('pins') as GeoJSONSource).setData(pinFeatures(pins))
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

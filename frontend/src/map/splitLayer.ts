// The easier and the harder way of a group that splits up, in the colours of their slopes. The source is `split`.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {FeatureCollection, LineString} from 'geojson'
import type {WayKind} from '../live/client'
import type {RouteOk} from '../route/follow'
import {routeFeatures} from './routeLayer'

export type SplitLines = Record<WayKind, RouteOk | null> & {/** The way that is looked at: the other one steps back. */ look: WayKind | null}

/** One feature per step; the way that is looked at lies on top. */
export function splitFeatures(s: SplitLines | null): FeatureCollection<LineString> {
    const order: WayKind[] = s?.look === 'easy' ? ['hard', 'easy'] : ['easy', 'hard']
    return {type: 'FeatureCollection', features: s ? order.flatMap((way, top) => routeFeatures(s[way]).features.map(f => (
        {...f, properties: {...f.properties, way, top, faint: s.look !== null && s.look !== way}}))) : []}
}

const LAYERS = ['split-casing', 'split-ski', 'split-lift', 'split-walk']

/** Draws both ways; null clears them. Throws while the style is loading. */
export function setSplitLines(map: maplibregl.Map, s: SplitLines | null) {
    if (!s && !map.getSource('split')) return
    if (!map.getSource('split')) {
        map.addSource('split', {type: 'geojson', data: splitFeatures(null)})
        const faint = {'line-opacity': ['case', ['get', 'faint'], 0.35, 1] as unknown as maplibregl.ExpressionSpecification}
        const look = {'line-join': 'round' as const, 'line-sort-key': ['get', 'top'] as unknown as maplibregl.ExpressionSpecification}
        const round = {...look, 'line-cap': 'round' as const}
        map.addLayer({id: 'split-casing', type: 'line', source: 'split', layout: round, paint: {'line-color': '#ffffff', 'line-width': 10, ...faint}})
        map.addLayer({id: 'split-ski', type: 'line', source: 'split', filter: ['==', ['get', 'kind'], 'ski'], layout: look, paint: {'line-color': ['get', 'color'], 'line-width': 6, ...faint}})
        map.addLayer({id: 'split-lift', type: 'line', source: 'split', filter: ['==', ['get', 'kind'], 'lift'], layout: look, paint: {'line-color': '#141a26', 'line-width': 6, 'line-dasharray': [2, 1.2], ...faint}})
        map.addLayer({id: 'split-walk', type: 'line', source: 'split', filter: ['==', ['get', 'kind'], 'walk'], layout: round, paint: {'line-color': '#6b7280', 'line-width': 6, 'line-dasharray': [0.1, 2], ...faint}})
        // The flag of the meeting point and the friends' dots stay on top.
        for (const top of ['meet-flag', 'meet-label', 'marker-circle', 'marker-label', 'live-circle', 'live-label']) if (map.getLayer(top)) map.moveLayer(top)
    }
    for (const id of LAYERS) map.setLayoutProperty(id, 'visibility', s ? 'visible' : 'none');
    (map.getSource('split') as GeoJSONSource).setData(splitFeatures(s))
}

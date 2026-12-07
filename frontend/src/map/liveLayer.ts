// Friends' live dots. The source is `live`; my own position is the blue dot the locate control draws.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {Feature, FeatureCollection, Point} from 'geojson'
import type {Member} from '../live/client'

export type Staleness = 'fresh' | 'old' | 'lost'

const FRESH_S = 120
const OLD_S = 300

/** A stable colour for an id: a hue from a hash of the id. */
export function memberColor(id: string): string {
    let h = 0
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
    return `hsl(${h % 360}, 70%, 45%)`
}

export function stalenessOf(age: number): Staleness {
    return age <= FRESH_S ? 'fresh' : age <= OLD_S ? 'old' : 'lost'
}

/**
 * One point per other member with a position. `name` is the member's text as sent, `label` what the map
 * writes ("name?" once lost). `elapsed` is how many seconds ago the list arrived: the ages in it are as of then.
 */
export function liveFeatures(members: Member[], myId: string, elapsed = 0): FeatureCollection<Point> {
    const features: Feature<Point>[] = []
    for (const m of members) {
        if (m.id === myId || m.lat === null || m.lon === null) continue
        const stale = stalenessOf(m.age + elapsed)
        features.push({
            type: 'Feature',
            properties: {name: m.name, color: memberColor(m.id), stale, label: stale === 'lost' ? `${m.name}?` : m.name},
            geometry: {type: 'Point', coordinates: [m.lon, m.lat]},
        })
    }
    return {type: 'FeatureCollection', features}
}

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}
const OPACITY = ['match', ['get', 'stale'], 'fresh', 1, 'old', 0.5, 0.35] as maplibregl.ExpressionSpecification

function ensure(map: maplibregl.Map) {
    if (map.getSource('live')) return
    map.addSource('live', {type: 'geojson', data: EMPTY})
    map.addLayer({id: 'live-circle', type: 'circle', source: 'live', paint: {
        'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-opacity': OPACITY,
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2, 'circle-stroke-opacity': OPACITY,
    }})
    map.addLayer({id: 'live-label', type: 'symbol', source: 'live',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top',
            'text-offset': [0, 0.9], 'text-max-width': 10, 'text-allow-overlap': true},
        paint: {'text-color': '#141a26', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6, 'text-opacity': OPACITY}})
}

/** Draws the other members; an empty list clears them. Throws while the style is loading. */
export function setMembers(map: maplibregl.Map, members: Member[], myId: string, elapsed = 0) {
    const data = liveFeatures(members, myId, elapsed)
    if (!data.features.length && !map.getSource('live')) return
    ensure(map);
    (map.getSource('live') as GeoJSONSource).setData(data)
}

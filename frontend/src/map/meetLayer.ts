// The group's meeting point: a flag with its label. Source `meet`, image `meet-flag`, layers `meet-flag` and `meet-label`.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {FeatureCollection, Point} from 'geojson'

type FlagPoint = {lat: number; lon: number; label: string}

const SIZE = 32
const POLE_W = 4
const CLOTH_H = 16
const EMPTY: FeatureCollection<Point> = {type: 'FeatureCollection', features: []}

/** The point with its label as sent (plain text); an empty label becomes `untitled`. */
export function meetFeatures(meet: FlagPoint | null, untitled: string): FeatureCollection<Point> {
    if (!meet) return EMPTY
    return {type: 'FeatureCollection', features: [{
        type: 'Feature',
        properties: {label: meet.label || untitled},
        geometry: {type: 'Point', coordinates: [meet.lon, meet.lat]},
    }]}
}

/** A pennant on a pole, drawn into RGBA pixels: the pole is columns 0-3, the cloth right of it in the top half. */
export function flagImage(): {width: 32; height: 32; data: Uint8Array} {
    const data = new Uint8Array(SIZE * SIZE * 4)
    const put = (x: number, y: number, r: number, g: number, b: number) => {
        const i = (y * SIZE + x) * 4
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255
    }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < POLE_W; x++) put(x, y, 0x14, 0x1a, 0x26)
    for (let y = 0; y < CLOTH_H; y++) {
        const reach = 24 - Math.abs(y - CLOTH_H / 2) * 2 // widest in the middle, a point to the right
        for (let x = POLE_W; x < POLE_W + reach; x++) put(x, y, 0xd9, 0x48, 0x0f)
    }
    return {width: 32, height: 32, data}
}

function ensure(map: maplibregl.Map) {
    if (map.getSource('meet')) return
    if (!map.hasImage('meet-flag')) map.addImage('meet-flag', flagImage()) // a style change can keep the image and drop the rest
    map.addSource('meet', {type: 'geojson', data: EMPTY})
    map.addLayer({id: 'meet-flag', type: 'symbol', source: 'meet',
        layout: {'icon-image': 'meet-flag', 'icon-anchor': 'bottom-left', 'icon-allow-overlap': true}})
    map.addLayer({id: 'meet-label', type: 'symbol', source: 'meet',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-anchor': 'left',
            'text-offset': [2.4, -1.2], 'text-max-width': 12, 'text-allow-overlap': true},
        paint: {'text-color': '#141a26', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6}})
}

/** Draws the flag and its label above everything else (the live dots included); null clears it. Throws while the style is loading. */
export function setMeetMarker(map: maplibregl.Map, meet: FlagPoint | null, untitled: string) {
    if (!meet && !map.getSource('meet')) return
    ensure(map);
    (map.getSource('meet') as GeoJSONSource).setData(meetFeatures(meet, untitled))
    map.moveLayer('meet-flag')
    map.moveLayer('meet-label')
}

/** True when the flag's layers are the top of the style, or when there are none to move. */
export function meetOnTop(map: maplibregl.Map): boolean {
    if (!map.getLayer('meet-label')) return true
    const layers = map.getStyle().layers
    return layers[layers.length - 1]?.id === 'meet-label'
}

/** Whether a tap lands on the flag: it means the flag then, and not the slope under it. */
export const onFlag = (map: maplibregl.Map, point: maplibregl.PointLike): boolean =>
    !!map.getLayer('meet-flag') && map.queryRenderedFeatures(point, {layers: ['meet-flag']}).length > 0

/** Calls `fn` when a tap lands on the flag. */
export function onMeetTap(map: maplibregl.Map, fn: () => void): () => void {
    const click = (e: maplibregl.MapMouseEvent) => {
        if (onFlag(map, e.point)) fn()
    }
    map.on('click', click)
    return () => { map.off('click', click) }
}

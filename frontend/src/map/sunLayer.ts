// The sun layer's data: every route edge cut into runs of equal light, as GeoJSON lines.
import type {FeatureCollection, LineString} from 'geojson'
import type {SunBlock} from '../sun/format'

export const SUN_LAYERS = ['sun-casing', 'sun-pieces', 'sun-hit'] as const;

/**
 * Per edge, runs of equal state merge. Segment i (sample i to i + 1) takes the state of sample i, and
 * adjacent pieces share their boundary sample so the line has no gap. `e` indexes block.edges.
 */
export function sunFeatures(block: SunBlock, states: Uint8Array): FeatureCollection<LineString, {s: number; e: number}> {
    const features: FeatureCollection<LineString, {s: number; e: number}>['features'] = [];
    block.edges.forEach((edge, e) => {
        const last = edge.start + edge.count - 1; // last sample; segments start at start..last - 1
        let from = edge.start;
        for (let i = edge.start; i < last; i++) {
            if (i + 1 < last && states[i + 1] === states[from]) continue;
            const coordinates: [number, number][] = [];
            for (let k = from; k <= i + 1; k++) coordinates.push([block.lon[k], block.lat[k]]);
            features.push({type: 'Feature', properties: {s: states[from], e}, geometry: {type: 'LineString', coordinates}});
            from = i + 1;
        }
    });
    return {type: 'FeatureCollection', features};
}

/** The edge index of the first tapped sun feature, or null. */
export function pickEdge(features: {properties?: {e?: unknown} | null}[]): number | null {
    const e = features[0]?.properties?.e;
    return typeof e === 'number' ? e : null;
}

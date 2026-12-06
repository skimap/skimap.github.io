// Per-segment numbers from segments.json (keyed by segment id), and the tilt arrow drawn on the
// map for a segment that has a fall line.
import type {Feature, FeatureCollection, LineString, Polygon} from 'geojson'

export interface SegmentStats {
    /** % */
    avg: number;
    /** % */
    max: number;
    /** % (null when level or rough) */
    tilt: number | null;
    /** metres (null with tilt) */
    drop: number | null;
    /** metres */
    len: number;
    /** metres */
    width: number;
    passes: number;
    rough: boolean;
    /** [lon, lat] */
    c: [number, number];
    /** whole degrees clockwise from north */
    heading: number;
    /** whole degrees clockwise from north (null with tilt) */
    fall: number | null;
    run: string | null;
    signed: 0 | 1 | 2 | null;
    measured: 0 | 1 | 2;
    verdict: 'steeper' | 'within' | null;
    steps: number;
    k: number | null;
    n: number | null;
    ends: [string, string];
    time_s: number | null;
}

const cache = new Map<string, Promise<Record<string, SegmentStats>>>();

/** Loads once per URL; a failed load is forgotten so the next call tries again. */
export function loadSegmentStats(url: string, fetchFn: typeof fetch = fetch): Promise<Record<string, SegmentStats>> {
    let p = cache.get(url);
    if (!p) {
        p = (async () => {
            const res = await fetchFn(url);
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            return await res.json() as Record<string, SegmentStats>;
        })();
        cache.set(url, p);
        p.catch(() => cache.delete(url));
    }
    return p;
}

const R = 6371008.8;
const rad = Math.PI / 180;

function destination([lon, lat]: [number, number], bearing: number, metres: number): [number, number] {
    const d = metres / R, b = bearing * rad, la = lat * rad, lo = lon * rad;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [lo2 / rad, la2 / rad];
}

/** An arrow from c, lengthM metres along the compass bearing: a line and a triangular head at its tip. */
export function tiltArrow(c: [number, number], bearing: number, lengthM = 40): FeatureCollection<LineString | Polygon> {
    const tip = destination(c, bearing, lengthM);
    const back = destination(c, bearing, lengthM * 0.7);
    const left = destination(back, bearing - 90, lengthM * 0.15);
    const right = destination(back, bearing + 90, lengthM * 0.15);
    const line: Feature<LineString> = {type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: [c, tip]}};
    const head: Feature<Polygon> = {type: 'Feature', properties: {}, geometry: {type: 'Polygon', coordinates: [[tip, left, right, tip]]}};
    return {type: 'FeatureCollection', features: [line, head]};
}

/** MapLibre returns rendered features topmost first. */
export function pickSegment(features: { properties: Record<string, unknown> | null }[]): string | null {
    for (const f of features) {
        const id = f.properties?.id;
        if (typeof id === 'string') return id;
    }
    return null;
}

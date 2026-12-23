// Per-segment numbers from segments.json (keyed by segment id), and the tilt arrow drawn on the
// map for a segment that has a fall line.
import type {Feature, FeatureCollection, LineString, Polygon} from 'geojson'
import type {StringKey} from '../i18n'

export interface SegmentStats {
    /** % (null when there is no number to show) */
    avg: number | null;
    /** % */
    max: number | null;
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
    measured: 0 | 1 | 2 | null;
    verdict: 'steeper' | 'within' | null;
    steps: number;
    k: number | null;
    n: number | null;
    ends: [string, string];
    time_s: number | null;
    /** ids of the descents that make it up (older builds lack it) */
    d?: number[];
    /** metres climbed, on an uphill segment only */
    up?: number;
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

export const RISE_ICON = 'rise-chevron';
const CHEVRON = 24;

/** A dark chevron pointing north, drawn into RGBA pixels; the map turns it to the direction of travel. */
export function riseChevron(): {width: number; height: number; data: Uint8Array} {
    const data = new Uint8Array(CHEVRON * CHEVRON * 4);
    for (let x = 2; x < CHEVRON - 2; x++) {
        const top = 5 + Math.floor(Math.abs(x - (CHEVRON - 1) / 2)); // the arms fall away from the tip
        for (let y = top; y < top + 4; y++) data.set([0x14, 0x1a, 0x26, 255], (y * CHEVRON + x) * 4);
    }
    return {width: CHEVRON, height: CHEVRON, data};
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

/** Piste grade colours for the signed and measured circles: blue, red, black. */
export const GRADE_COLORS = ['#0d4fb0', '#d7262b', '#141a26'] as const;

export interface TiltText {
    key: 'seg.tilt' | 'seg.level' | null;
    side?: 'left' | 'right';
    pct?: number;
}

/** What to say about the cross slope: a side and whole percent, "level", or nothing for a rough segment.
 * A positive tilt means the ground falls to the skier's right. */
export function tiltText(s: SegmentStats): TiltText {
    if (s.tilt !== null) return {key: 'seg.tilt', side: s.tilt > 0 ? 'right' : 'left', pct: Math.round(Math.abs(s.tilt))};
    return s.rough ? {key: null} : {key: 'seg.level'};
}

/** The lower edge looking downhill, the other edge, and the drop between them in whole metres. */
export function dropText(s: SegmentStats): { side: 'left' | 'right'; other: 'left' | 'right'; m: number } | null {
    if (s.tilt === null || s.drop === null) return null;
    const right = s.tilt > 0;
    return {side: right ? 'right' : 'left', other: right ? 'left' : 'right', m: Math.round(s.drop)};
}

/** The sentence beside the signed and measured circles. */
export function verdictKey(s: SegmentStats): StringKey {
    if (s.signed === null) return s.k === null ? 'seg.offPiste' : 'seg.ungraded';
    if (s.verdict === 'steeper') return s.steps >= 2 ? 'seg.steeper2' : 'seg.steeper';
    return 'seg.within';
}

/** A whole-percent steepness; "–" when there is none, and "≈" ahead of a rough one. */
export function percentText(v: number | null, rough: boolean): string {
    if (v === null) return '–';
    return `${rough ? '≈' : ''}${Math.round(v)}%`;
}

/** The verdict row (signed → measured and the sentence) is for well-covered segments with a measurement only. */
export function showVerdict(s: SegmentStats): boolean {
    return !s.rough && s.measured !== null;
}

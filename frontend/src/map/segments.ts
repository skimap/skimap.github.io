// Per-segment numbers from segments.json (keyed by segment id), the icons of the travel arrows and the
// band along the low edge of a tilted segment: that is yellow, the way people ski is dark or white.
import type {FeatureCollection, LineString} from 'geojson'
import type {StringKey} from '../i18n'
import {FLAT_DASH_COLOR} from '../legend'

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
    /** skied both ways, or a flat area; absent for a plain run */
    kind?: 'link' | 'hub';
    /** simplified centre line in the direction of travel, [lon, lat]; only with a tilt */
    line?: [number, number][];
    /** its low edge as the map build measured it, in the direction of travel, [lon, lat]; not in older builds */
    low?: [number, number][];
}

const cache = new Map<string, Promise<Record<string, SegmentStats>>>();

/** Whether the steepest part is more than a phone's error: nothing marked is steeper than 100 %, and a few recordings
 *  can make a spike of any height. The resort pages use the same rule (tools/resorts.py `_plausible`). */
export function believableMax(s: Pick<SegmentStats, 'avg' | 'max' | 'd'>): boolean {
    if (s.max == null || s.avg == null) return true;
    const max = Math.abs(s.max);
    return max <= 100 && (max <= 3 * Math.abs(s.avg) || (s.d?.length ?? 0) > 3);
}

/** Loads once per URL; a failed load is forgotten so the next call tries again. */
export function loadSegmentStats(url: string, fetchFn: typeof fetch = fetch): Promise<Record<string, SegmentStats>> {
    let p = cache.get(url);
    if (!p) {
        p = (async () => {
            const res = await fetchFn(url);
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            const all: unknown = await res.json();
            if (typeof all !== 'object' || all === null || Array.isArray(all)) throw new Error(`${url}: not a list of sections`);
            const stats = all as Record<string, SegmentStats>;
            for (const s of Object.values(stats)) if (!believableMax(s)) s.max = null;
            return stats;
        })();
        cache.set(url, p);
        p.catch(() => cache.delete(url));
    }
    return p;
}

export type WayShape = 'arrow' | 'two' | 'chevron';

/** The outlines of the travel icons on a WAY_SIZE square, pointing north: one way, both ways, uphill. */
export const WAY_SIZE = 40;
export const WAY_SHAPES: Record<WayShape, [number, number][]> = {
    arrow: [[20, 4], [31, 19], [23, 19], [23, 35], [17, 35], [17, 19], [9, 19]],
    two: [[20, 4], [30, 16], [23, 16], [23, 24], [30, 24], [20, 36], [10, 24], [17, 24], [17, 16], [10, 16]],
    chevron: [[20, 10], [33, 23], [33, 30], [20, 17], [7, 30], [7, 23]],
};

const INK = [0x14, 0x1a, 0x26], WHITE = [255, 255, 255];
const EDGE_PX = 3;

function inside(x: number, y: number, ring: [number, number][]): boolean {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < xi + (y - yi) / (yj - yi) * (xj - xi)) odd = !odd;
    }
    return odd;
}

function distance(x: number, y: number, ring: [number, number][]): number {
    return Math.min(...ring.map(([x0, y0], i) => {
        const [x1, y1] = ring[(i + 1) % ring.length], dx = x1 - x0, dy = y1 - y0;
        const u = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(x - x0 - u * dx, y - y0 - u * dy);
    }));
}

/** The RGBA pixels of an icon named way-<shape>-<dark|white|selected>, null for any other name; the map
 *  turns it to the direction of travel. The selected one is dark with a white edge. */
export function wayIcon(name: string): {width: number; height: number; data: Uint8Array} | null {
    const m = /^way-(arrow|two|chevron)-(dark|white|selected)$/.exec(name);
    if (!m) return null;
    const ring = WAY_SHAPES[m[1] as WayShape];
    const fill = m[2] === 'white' ? WHITE : INK;
    const edge = m[2] === 'selected';
    const data = new Uint8Array(WAY_SIZE * WAY_SIZE * 4);
    const AT = [0.25, 0.75]; // four samples a pixel smooth the slanted sides
    for (let y = 0; y < WAY_SIZE; y++) {
        for (let x = 0; x < WAY_SIZE; x++) {
            let ink = 0, rim = 0;
            for (const sx of AT) {
                for (const sy of AT) {
                    if (inside(x + sx, y + sy, ring)) ink++;
                    else if (edge && distance(x + sx, y + sy, ring) <= EDGE_PX) rim++;
                }
            }
            if (!ink && !rim) continue;
            const rgb = fill.map((c, k) => Math.round((c * ink + WHITE[k] * rim) / (ink + rim)));
            data.set([...rgb, Math.round(255 * (ink + rim) / 4)], (y * WAY_SIZE + x) * 4);
        }
    }
    return {width: WAY_SIZE, height: WAY_SIZE, data};
}

/** The pattern on flat ground (flat-ground): small level dashes, every second row shifted by half,
 *  and nothing between them: the wash holds the ground's colour. 32 px, as MapLibre wants a power of two for a seamless fill. */
export const FLAT_PATTERN = 'flat-ground';
const FLAT_PX = 32, DASH_LEN = 10, DASH_H = 2, DASHES = [[7, 3], [23, 19]]; // [top, left] of each dash
export function flatPattern(name: string): {width: number; height: number; data: Uint8Array} | null {
    if (name !== FLAT_PATTERN) return null;
    const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const dash = [...rgb(FLAT_DASH_COLOR), 255];
    const data = new Uint8Array(FLAT_PX * FLAT_PX * 4);
    for (let y = 0; y < FLAT_PX; y++) {
        for (let x = 0; x < FLAT_PX; x++) {
            const on = DASHES.some(([top, left]) => y >= top && y < top + DASH_H && x >= left && x < left + DASH_LEN);
            if (on) data.set(dash, (y * FLAT_PX + x) * 4);
        }
    }
    return {width: FLAT_PX, height: FLAT_PX, data};
}

/** The tilt's own colour: none of the piste, grade or rise colours. Drawn with a dark edge. */
export const TILT_COLOR = '#ffb000';
/** The colours of the card's picture of the tilt: the same on a light and a dark card. */
export const TILT_PICTURE = {sky: '#dcebfa', snow: '#ffffff', ink: '#141a26', coat: '#1d6fdc'} as const;
/** The band's width in px, under 10 %, from 10 % and from 20 % of tilt. */
export const TILT_BAND_PX = [11, 15, 20] as const;
export const tiltStep = (pct: number): 0 | 1 | 2 => (Math.abs(pct) < 10 ? 0 : Math.abs(pct) < 20 ? 1 : 2);

/** A dark chevron on the band (tilt-right, tilt-left), for a line in the direction of travel: it points to that side
 *  of the line. Drawn for a band of 20 px, at two pixels a px, with no room to spare at its sides: the map keeps
 *  the images that far apart. */
export function tiltChevron(name: string): {width: number; height: number; data: Uint8Array} | null {
    const m = /^tilt-(right|left)$/.exec(name);
    if (!m) return null;
    const px = 38, mid = px / 2, down = m[1] === 'right' ? 9 : -9; // right of a line that runs to the east is down
    const tip: [number, number] = [mid, mid + down];
    const legs = [mid - 14, mid + 14].map((x): [number, number][] => [[x, mid - down], tip]);
    const data = new Uint8Array(px * px * 4);
    for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
            const cover = Math.max(0, Math.min(1, 4.4 - Math.min(...legs.map(leg => distance(x + 0.5, y + 0.5, leg)))));
            if (cover) data.set([...INK, Math.round(255 * cover)], (y * px + x) * 4);
        }
    }
    return {width: px, height: px, data};
}

const TILT_OUT_M = 8; // the least distance of the band from the centre line
const EDGE_EVERY_M = 5;

const M_PER_DEG = 111195;

const HOOK_M = 30;

/** Which steps of a line (step i ends at point i) belong to a hook: a stretch more than 90 degrees off the
 *  segment's heading that lies wholly within HOOK_M of one end. A hairpin is longer and is kept. */
function hooks(xy: number[][], along: number[], heading: number): boolean[] {
    const h = heading * Math.PI / 180, total = along[along.length - 1];
    const against = xy.map((p, i) => i > 0 && (p[0] - xy[i - 1][0]) * Math.sin(h) + (p[1] - xy[i - 1][1]) * Math.cos(h) < 0);
    const out = against.map(() => false);
    for (let i = 1, j = 1; i < xy.length; i = j) {
        for (j = i + 1; j < xy.length && against[j] === against[i]; j++);
        if (against[i] && (along[j - 1] <= HOOK_M || along[i - 1] >= total - HOOK_M)) out.fill(true, i, j);
    }
    return out;
}

/** The low edge worked out from the centre line, for a map from before the build measured it: half the average
 *  width out to the low side, without the hooks at the ends of the line. */
function edgeFromCentre(line: [number, number][], tilt: number, width: number, heading: number): [number, number][] {
    if (line.length < 2) return [];
    const [lon0, lat0] = line[0];
    const kx = M_PER_DEG * Math.cos(lat0 * Math.PI / 180);
    const xy = line.map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG]);
    const along = [0];
    for (let i = 1; i < xy.length; i++) along.push(along[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    const total = along[along.length - 1];
    const outer = Math.max(width / 2, TILT_OUT_M), side = Math.sign(tilt);
    const count = Math.max(2, Math.floor(total / EDGE_EVERY_M) + 1);
    const hooked = hooks(xy, along, heading);
    const out: [number, number][] = [];
    for (let n = 0, i = 1; n < count; n++) {
        const d = total * n / (count - 1);
        while (i < xy.length - 1 && along[i] < d) i++;
        const step = along[i] - along[i - 1];
        if (!step || hooked[i]) continue;
        const u = (d - along[i - 1]) / step;
        const [x0, y0] = xy[i - 1], dx = xy[i][0] - x0, dy = xy[i][1] - y0;
        out.push([lon0 + (x0 + u * dx + side * dy / step * outer) / kx, lat0 + (y0 + u * dy - side * dx / step * outer) / M_PER_DEG]);
    }
    return out;
}

/** The low edge of a tilted section as one line in the direction of travel, with the side it is on (`s`: 1 the
 *  right of travel, -1 the left) and the width of its band (`w`, px). Nothing for a section without a tilt. */
export function lowEdge(s: SegmentStats): FeatureCollection<LineString, {s: 1 | -1; w: number}> {
    const edge = s.kind || !s.tilt ? [] : s.low ?? (s.line ? edgeFromCentre(s.line, s.tilt, s.width, s.heading) : []);
    return {type: 'FeatureCollection', features: edge.length < 2 ? [] : [{type: 'Feature',
        properties: {s: s.tilt! > 0 ? 1 : -1, w: TILT_BAND_PX[tiltStep(s.tilt!)]}, geometry: {type: 'LineString', coordinates: edge}}]};
}

/** MapLibre returns rendered features topmost first. */
export function pickSegment(features: { properties: Record<string, unknown> | null }[]): string | null {
    for (const f of features) {
        const id = f.properties?.id;
        if (typeof id === 'string') return id;
    }
    return null;
}

/** Piste grade colours for the marked and average circles: blue, red, black. */
export const GRADE_COLORS = ['#0d4fb0', '#d7262b', '#141a26'] as const;

export interface TiltText {
    key: 'seg.tilt' | 'seg.level' | null;
    side?: 'left' | 'right';
    pct?: number;
}

/** What to say about the cross slope: a side and whole percent, "level", or nothing for a rough segment, a
 * two-way link or a flat area (no single direction to lean from).
 * A positive tilt means the ground falls to the skier's right. */
export function tiltText(s: SegmentStats): TiltText {
    if (s.kind) return {key: null};
    if (s.tilt !== null) return {key: 'seg.tilt', side: s.tilt > 0 ? 'right' : 'left', pct: Math.round(Math.abs(s.tilt))};
    return s.rough ? {key: null} : {key: 'seg.level'};
}

const COMPASS = ['dir.n', 'dir.ne', 'dir.e', 'dir.se', 'dir.s', 'dir.sw', 'dir.w', 'dir.nw'] as const;

/** The compass word for a bearing in degrees clockwise from north. */
export const compassKey = (heading: number) => COMPASS[((Math.round(heading / 45) % 8) + 8) % 8];

/** The lower edge looking downhill, the other edge, and the drop between them in whole metres. */
export function dropText(s: SegmentStats): { side: 'left' | 'right'; other: 'left' | 'right'; m: number } | null {
    if (s.kind || s.tilt === null || s.drop === null) return null;
    const right = s.tilt > 0;
    return {side: right ? 'right' : 'left', other: right ? 'left' : 'right', m: Math.round(s.drop)};
}

/** The piste grade of a steepness in %: a limit belongs to the grade below it (GRADE_TOPS in tools/surface/colors.py). */
export const gradeOf = (pct: number): 0 | 1 | 2 => (pct <= 25 ? 0 : pct <= 40 ? 1 : 2);

/** The sentence beside the circles: the average against the marked colour. */
export function verdictKey(s: SegmentStats): StringKey {
    if (s.signed === null) return s.k === null ? 'seg.offPiste' : 'seg.ungraded';
    if (s.verdict === 'steeper') return s.steps >= 2 ? 'seg.steeper2' : 'seg.steeper';
    if (s.avg !== null && gradeOf(Math.abs(s.avg)) > s.signed) return 'seg.edge';
    return s.measured !== null && s.measured < s.signed ? 'seg.easier' : 'seg.within';
}

/** The steepest part, when its colour is harder than the average's. Null for a section without one direction
 *  (its numbers have no sign), an uphill stretch and a rough section. */
export function stretchOf(s: SegmentStats): {grade: 0 | 1 | 2; pct: number} | null {
    if (s.kind || s.up !== undefined || s.rough) return null;
    if (s.avg === null || s.max === null || s.measured === null) return null;
    return s.measured > gradeOf(s.avg) ? {grade: s.measured, pct: Math.round(s.max)} : null;
}

/** A whole-percent steepness; "–" when there is none, and "≈" ahead of a rough one. */
export function percentText(v: number | null, rough: boolean): string {
    if (v === null) return '–';
    return `${rough ? '≈' : ''}${Math.round(v)}%`;
}

/** Why the numbers of a rough section are rough: one or two runs, or runs that cover only part of it. */
export function roughKey(s: SegmentStats): 'seg.rough' | 'seg.roughPart' | null {
    if (!s.rough) return null;
    return s.passes <= 2 ? 'seg.rough' : 'seg.roughPart';
}

/** The verdict row (marked → average and the sentence) is for well-covered segments with a measurement only. */
export function showVerdict(s: SegmentStats): boolean {
    return !s.rough && s.measured !== null && s.avg !== null;
}

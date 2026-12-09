// offline.json: per-resort extents, archive sizes and tile lists (built by tools/offline_index.py),
// and the choice of the resort for the map view.
import {Manifest, tileUrl} from '../map/manifest'
import type {ArchiveKey} from './store'

/** `tiles` is run-length pairs: [start tile id, count, ...]. */
export interface OfflineArchive { bytes: number; tiles: number[] }

export interface OfflineArea {
    point: [number, number];                       // [lat, lon]
    bbox: [number, number, number, number];        // [west, south, east, north], degrees
    bytes: number;
    sun?: number;                                  // bytes of the resort's sun data (header, directory, block)
    archives: Partial<Record<ArchiveKey, OfflineArchive>>;
}

export interface OfflineIndex {
    format: 1;
    json: Partial<Record<'descents' | 'segstats' | 'routes', number>>;
    areas: Record<string, OfflineArea>;
}

/** The manifest has no offline file, or it cannot be fetched: null. */
export async function loadOfflineIndex(m: Manifest, fetchFn: typeof fetch = fetch): Promise<OfflineIndex | null> {
    if (!m.offline) return null;
    try {
        const res = await fetchFn(tileUrl(m, 'offline'));
        if (!res.ok) return null;
        const index = await res.json();
        return index?.format === 1 && index.areas ? index as OfflineIndex : null;
    } catch {
        return null;
    }
}

export function expandRuns(runs: number[]): number[] {
    const ids: number[] = [];
    for (let i = 0; i + 1 < runs.length; i += 2) {
        for (let k = 0; k < runs[i + 1]; k++) ids.push(runs[i] + k);
    }
    return ids;
}

const NEAR_KM = 30;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const rad = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
        + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The resort whose box holds the view centre (nearest point if several), else the nearest point within 30 km. */
export function areaForView(index: OfflineIndex, lat: number, lon: number): string | null {
    let inside: string | null = null;
    let insideKm = Infinity;
    let near: string | null = null;
    let nearKm = Infinity;
    for (const [name, area] of Object.entries(index.areas)) {
        const km = distanceKm(lat, lon, area.point[0], area.point[1]);
        const [w, s, e, n] = area.bbox;
        if (lon >= w && lon <= e && lat >= s && lat <= n && km < insideKm) { inside = name; insideKm = km; }
        if (km < nearKm) { near = name; nearKm = km; }
    }
    if (inside) return inside;
    return nearKm <= NEAR_KM ? near : null;
}

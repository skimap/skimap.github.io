// offline.json: every ski area that can be saved, with its box and the size of each part (built by
// tools/offline_index.py, which describes the rows), and the choice of the area for the map view.
import {Manifest, tileUrl} from '../map/manifest'
import type {ArchiveKey} from './store'

export type JsonKey = 'descents' | 'segstats' | 'routes' | 'routeseu' | 'areas' | 'resorts' | 'huts';

export interface OfflineArea {
    id: string;
    name: string | null;
    /** The resort's name in map_data.json, under which earlier saves are kept. */
    was: string | null;
    point: [number, number];                       // [lat, lon]
    bbox: [number, number, number, number];        // [west, south, east, north], degrees
    /** The area's entry in sun.bin or sun-eu.bin, and the bytes a phone downloads for it. */
    sun: {file: 'sun' | 'suneu'; name: string; bytes: number} | null;
    shade: number;                                 // bytes of the terrain shading tiles
    bytes: Partial<Record<ArchiveKey, number>>;    // stored tile bytes per archive
}

export interface OfflineIndex {
    json: Partial<Record<JsonKey, number>>;
    areas: OfflineArea[];
}

const ARCHIVES: string[] = ['basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe'] satisfies ArchiveKey[];
const JSON_FILES: JsonKey[] = ['descents', 'segstats', 'routes', 'routeseu', 'areas', 'resorts', 'huts'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const isNums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);

function isBox(v: unknown): v is OfflineArea['bbox'] {
    return isNums(v, 4) && v[0] <= v[2] && v[1] <= v[3];
}

/** A format 2 row, null when it is not one. */
function fromRow(row: unknown, archives: unknown[]): OfflineArea | null {
    if (!Array.isArray(row)) return null;
    const [id, name, was, lat, lon, west, south, east, north, sunFile, sunName, sunBytes, shade, sizes] = row;
    const bbox = [west, south, east, north];
    if (!isText(id) || !isTextOrNull(name) || !isTextOrNull(was) || !isNum(lat) || !isNum(lon) || !isBox(bbox)
        || !isNum(shade) || !isNums(sizes, archives.length)) return null;
    let sun: OfflineArea['sun'] = null;
    if (sunFile !== 0) {
        const file = sunFile === 1 ? 'sun' : sunFile === 2 ? 'suneu' : null;
        if (!file || !isText(sunName) || !isNum(sunBytes)) return null;
        sun = {file, name: sunName, bytes: sunBytes};
    }
    const bytes: OfflineArea['bytes'] = {};
    archives.forEach((key, i) => {
        if (ARCHIVES.includes(key as string)) bytes[key as ArchiveKey] = sizes[i];
    });
    return {id, name, was, point: [lat, lon], bbox, sun, shade, bytes};
}

/** A format 1 resort, null when broken. Its tile lists are ignored. */
function fromResort(name: string, resort: unknown): OfflineArea | null {
    if (!isObj(resort)) return null;
    const {point, bbox, sun, archives} = resort;
    if (!isNums(point, 2) || !isBox(bbox) || !isObj(archives)) return null;
    const bytes: OfflineArea['bytes'] = {};
    for (const [key, archive] of Object.entries(archives)) {
        if (!ARCHIVES.includes(key)) continue;
        if (!isObj(archive) || !isNum(archive.bytes)) return null;
        bytes[key as ArchiveKey] = archive.bytes;
    }
    return {
        id: name, name, was: name, point: [point[0], point[1]], bbox,
        sun: isNum(sun) ? {file: 'sun', name, bytes: sun} : null, shade: 0, bytes,
    };
}

/** Format 2, or format 1 (the 35 resorts) in the same shape; broken rows are left out. Else null. */
export function parseOfflineIndex(json: unknown): OfflineIndex | null {
    if (!isObj(json)) return null;
    let areas: Array<OfflineArea | null>;
    const {format, areas: listed, archives} = json;
    if (format === 2 && Array.isArray(listed) && Array.isArray(archives)) {
        areas = listed.map(row => fromRow(row, archives));
    } else if (format === 1 && isObj(listed)) {
        areas = Object.entries(listed).map(([name, resort]) => fromResort(name, resort));
    } else return null;
    const sizes: OfflineIndex['json'] = {};
    for (const key of JSON_FILES) {
        const n = isObj(json.json) ? json.json[key] : undefined;
        if (isNum(n)) sizes[key] = n;
    }
    return {json: sizes, areas: areas.filter(a => a !== null)};
}

/** The manifest has no offline file, or it cannot be fetched or read: null. */
export async function loadOfflineIndex(m: Manifest, fetchFn: typeof fetch = fetch): Promise<OfflineIndex | null> {
    if (!m.offline) return null;
    try {
        const res = await fetchFn(tileUrl(m, 'offline'));
        return res.ok ? parseOfflineIndex(await res.json()) : null;
    } catch {
        return null;
    }
}

/** Everything a new save of the area downloads. */
export function areaBytes(area: OfflineArea, json: OfflineIndex['json']): number {
    const sum = (sizes: Partial<Record<string, number>>) => Object.values(sizes).reduce<number>((a, b) => a + (b ?? 0), 0);
    return sum(area.bytes) + area.shade + (area.sun?.bytes ?? 0) + sum(json);
}

/** The area a saved record stands for: by id, else by the resort name it was saved under, as its key or title. */
export function areaOfRecord(index: OfflineIndex, recordName: string, title?: string): OfflineArea | null {
    return index.areas.find(a => a.id === recordName) ?? index.areas.find(a => a.was === recordName)
        ?? (title ? index.areas.find(a => a.was === title) : undefined) ?? null;
}

const NEAR_KM = 30;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const rad = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
        + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The area whose box holds the view centre (nearest point if several), else the nearest point within 30 km. */
export function areaForView(index: OfflineIndex, lat: number, lon: number): OfflineArea | null {
    let inside: OfflineArea | null = null;
    let insideKm = Infinity;
    let near: OfflineArea | null = null;
    let nearKm = Infinity;
    for (const area of index.areas) {
        const km = distanceKm(lat, lon, area.point[0], area.point[1]);
        const [w, s, e, n] = area.bbox;
        if (lon >= w && lon <= e && lat >= s && lat <= n && km < insideKm) { inside = area; insideKm = km; }
        if (km < nearKm) { near = area; nearKm = km; }
    }
    if (inside) return inside;
    return nearKm <= NEAR_KM ? near : null;
}

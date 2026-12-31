import {decimal} from '../ui/num'
import type {Lang} from '../i18n'
// Per-descent numbers from descents.json (written by ski_renderer --export-geojson), and the
// logic that turns a tap into a descent.

export interface DescentStats {
    id: number;
    /** The source file, e.g. "a.gpx" or "day-abc-1.gpx" for a visitor's upload. */
    file: string;
    /** null for a visitor's upload, whose date is not kept */
    date: string | null;
    /** The year the winter ends in; 0 or absent when not known. */
    season?: number;
    /** metres */
    len: number;
    /** metres */
    drop: number;
    /** % */
    avg: number;
    /** % */
    max: number;
}

/** The first zoom that shows recorded runs (tracks.pmtiles, tools/build_vectors.py). */
export const DESCENTS_FROM = 6;

const cache = new Map<string, Promise<Map<number, DescentStats>>>();

/** Loads once per URL; a failed load is forgotten so the next call tries again. */
export function loadDescentStats(url: string, fetchFn: typeof fetch = fetch): Promise<Map<number, DescentStats>> {
    let p = cache.get(url);
    if (!p) {
        p = (async () => {
            const res = await fetchFn(url);
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            const rows: unknown = await res.json();
            if (!Array.isArray(rows)) throw new Error(`${url}: not a list of descents`);
            return new Map((rows as DescentStats[]).filter(r => typeof r?.id === 'number' && typeof r.file === 'string').map(r => [r.id, {id: r.id, file: r.file, date: r.date ?? null, season: r.season, len: r.len, drop: r.drop, avg: r.avg, max: r.max}]));
        })();
        cache.set(url, p);
        p.catch(() => cache.delete(url));
    }
    return p;
}

/** MapLibre returns rendered features topmost first. */
export function pickDescent(features: { properties: Record<string, unknown> | null }[]): number | null {
    for (const f of features) {
        const d = f.properties?.d;
        if (typeof d === 'number') return d;
    }
    return null;
}

export function formatLength(m: number, lang: Lang): string {
    if (m < 1000) return `${Math.round(m)} m`;
    const km = m / 1000;
    return `${km < 10 ? decimal(km, 1, lang) : Math.round(km)} km`;
}

/** A descent's YYYY-MM-DD date written out in the language, or null when the track had no
 *  usable date (the sheet then shows none instead of "Invalid Date"). */
export function formatDate(date: string | null, lang: Lang): string | null {
    if (date === null) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return null;
    return d.toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB', {year: 'numeric', month: 'long', day: 'numeric'});
}

// Per-descent numbers from descents.json (written by ski_renderer --export-geojson), and the
// logic that turns a tap into a descent.

export interface DescentStats {
    id: number;
    date: string;
    /** metres */
    len: number;
    /** metres */
    drop: number;
    /** % */
    avg: number;
    /** % */
    max: number;
}

const cache = new Map<string, Promise<Map<number, DescentStats>>>();

/** Loads once per URL; a failed load is forgotten so the next call tries again. */
export function loadDescentStats(url: string, fetchFn: typeof fetch = fetch): Promise<Map<number, DescentStats>> {
    let p = cache.get(url);
    if (!p) {
        p = (async () => {
            const res = await fetchFn(url);
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            const rows: DescentStats[] = await res.json();
            return new Map(rows.map(r => [r.id, {id: r.id, date: r.date, len: r.len, drop: r.drop, avg: r.avg, max: r.max}]));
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

export function formatLength(m: number): string {
    if (m < 1000) return `${Math.round(m)} m`;
    const km = m / 1000;
    return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

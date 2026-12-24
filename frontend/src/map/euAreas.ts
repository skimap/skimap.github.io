import type {Option} from '../components/SkiAreaSelector'

/** One European ski area from areas.json. */
export interface EuArea { id: string; name: string; lat: number; lon: number; country: string | null;
    /** Somebody recorded a descent there. */
    tracked?: boolean
    /** For the search only: no slope has it as its first area, so nothing is computed for it. */
    more?: boolean }

const loads = new Map<string, Promise<EuArea[]>>();

function parse(json: unknown): EuArea[] {
    const {areas, more} = (json ?? {}) as {areas?: unknown; more?: unknown};
    if (!Array.isArray(areas)) return [];
    return rowsOf(areas).concat(Array.isArray(more) ? rowsOf(more).map(a => ({...a, more: true})) : []);
}

function rowsOf(rows: unknown[]): EuArea[] {
    const out: EuArea[] = [];
    for (const r of rows) {
        if (!r || typeof r !== 'object') continue;
        const {id, name, lat, lon, country, tracked} = r as Record<string, unknown>;
        if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) continue;
        if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        out.push({id, name: name.trim(), lat, lon, country: typeof country === 'string' && country ? country : null,
            ...(tracked === true ? {tracked} : {})});
    }
    return out;
}

/** The areas of one url, fetched once; a failed fetch is not remembered, so the next call retries. */
export function loadEuAreas(url: string, fetchFn: typeof fetch = fetch): Promise<EuArea[]> {
    const known = loads.get(url);
    if (known) return known;
    const p = (async () => {
        const res = await fetchFn(url);
        if (!res.ok) throw new Error(`areas ${res.status}`);
        return parse(await res.json());
    })();
    loads.set(url, p);
    p.catch(() => { if (loads.get(url) === p) loads.delete(url); });
    return p;
}

/** Lazy loader state: nothing is fetched until ask(); a failure is silent (null) and the next ask retries. */
export function createEuAreasLoader(url: string | undefined, fetchFn: typeof fetch = fetch) {
    let loaded: EuArea[] = [];
    return {
        areas: () => loaded,
        async ask(): Promise<EuArea[] | null> {
            if (!url) return null;
            try { loaded = await loadEuAreas(url, fetchFn); return loaded; } catch { return null; }
        },
    };
}

const EXTRA: Record<string, string> = {'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe'};

/** Lower case, accents stripped: "Zöldmező" and "zoldmezo" fold to the same text. */
export function fold(s: string): string {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[øđðłßæœ]/g, c => EXTRA[c]);
}

const SAME_NAME_KM = 15; // a recorded resort is the European area of the same name this close, as in tools/offline_index.py ...
const SAME_PLACE_KM = 2; // ... else the nearest one this close: the archive's names differ ("Skigebiet Stuhleck - Semmering")

/** The European area each recorded resort is, by the resort's name: at most one each, and none given twice.
 *  Exact names go first, for all resorts, then the nearest pairs. */
function sameAreas(track: Record<string, [number, number]>, eu: EuArea[]): Map<string, EuArea> {
    const pairs: {name: string; area: EuArea; exact: boolean; km: number}[] = [];
    for (const [name, [lat, lon]] of Object.entries(track)) {
        const kLon = 111.2 * Math.cos(lat * Math.PI / 180);
        for (const area of eu) {
            const km = Math.hypot((area.lat - lat) * 111.2, (area.lon - lon) * kLon);
            const exact = area.name === name;
            if (km <= (exact ? SAME_NAME_KM : SAME_PLACE_KM)) pairs.push({name, area, exact, km});
        }
    }
    pairs.sort((a, b) => Number(b.exact) - Number(a.exact) || a.km - b.km);
    const found = new Map<string, EuArea>(), taken = new Set<EuArea>();
    for (const {name, area} of pairs) {
        if (found.has(name) || taken.has(area)) continue;
        found.set(name, area);
        taken.add(area);
    }
    return found;
}

/** Each resort once: the recorded ones first, joined with the European area they are, then the other areas; a
 *  repeated name gets its country. */
export function searchOptions(track: Record<string, [number, number]>, eu: EuArea[]): Option[] {
    const same = sameAreas(track, eu);
    const taken = new Set(same.values());
    const others = eu.filter(a => !taken.has(a));
    const counts = new Map<string, number>();
    for (const n of [...Object.keys(track), ...others.map(a => a.name)]) counts.set(n, (counts.get(n) ?? 0) + 1);
    const own: Option[] = Object.entries(track)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, coords]) => {
            const area = same.get(name);
            return {value: name, label: name, coords, recorded: true, keys: [...new Set([name, area?.name ?? name].map(fold))],
                ...(area ? {id: area.id} : {}), ...(area?.country ? {country: area.country} : {})};
        });
    const europe: Option[] = others.map(a => {
        const label = (counts.get(a.name) ?? 0) > 1 && a.country ? `${a.name} (${a.country})` : a.name;
        return {value: `eu:${a.id}`, label, id: a.id, coords: [a.lat, a.lon], keys: [fold(label)],
            ...(a.country ? {country: a.country} : {}), ...(a.tracked ? {recorded: true as const} : {})};
    });
    return own.concat(europe);
}

/** The options for a query: none typed gives the places somebody recorded in; else the matches on any name, prefix first, at most cap. */
export function matchOptions(options: Option[], query: string, cap = 50): Option[] {
    const q = fold(query.trim());
    if (!q) return options.filter(o => o.recorded).sort((a, b) => a.label.localeCompare(b.label));
    const prefix: Option[] = [], rest: Option[] = [];
    for (const o of options) {
        const keys = o.keys ?? [fold(o.label)];
        if (keys.some(k => k.startsWith(q))) { if (prefix.length < cap) prefix.push(o); }
        else if (prefix.length + rest.length < cap && keys.some(k => k.includes(q))) rest.push(o);
    }
    return prefix.concat(rest).slice(0, cap);
}

import type {Option} from '../components/SkiAreaSelector'
import {TILES_BASE} from './manifest'

/** A town near a ski area: how far from its slopes, and its names, the local one first. */
export interface Town { km: number; names: string[] }

/** One European ski area from areas.json. `name` is empty where it has none, nor a lift with one: placeName
 *  (resort/places.ts) then calls it after the town `near` it. */
export interface EuArea { id: string; name: string; lat: number; lon: number; country: string | null;
    /** Metres, halfway up its runs. */
    elev?: number
    /** Somebody recorded a descent there. */
    tracked?: boolean
    /** Its name, if any, is its lift's: OpenStreetMap has none for it (tools/unnamed.py). */
    unnamed?: true
    near?: string
    /** The address of its page, and the file with what the page shows where nobody recorded (tools/area_cards.py). */
    slug?: string
    card?: string
    /** The file that says which of its lines LiftRadar reports on (tools/status_match.py). */
    status?: string
    /** For the search only: no slope has it as its first area, so nothing is computed for it. */
    more?: boolean
    /** The nearest and the largest towns around, nearest first. */
    towns?: Town[] }

const loads = new Map<string, Promise<EuArea[]>>();

function parse(json: unknown): EuArea[] {
    const {areas, more} = (json ?? {}) as {areas?: unknown; more?: unknown};
    if (!Array.isArray(areas)) return [];
    return rowsOf(areas).concat(Array.isArray(more) ? rowsOf(more).map(a => ({...a, more: true})) : []);
}

/** The `towns` of a row, [[km, name, other names...], ...]; a map from before they existed has none. */
/** The file of an area's `card`. */
export const cardUrl = (hash: string): string => `${TILES_BASE}/cards/eu/${hash}.json`;

function townsOf(rows: unknown): Town[] {
    if (!Array.isArray(rows)) return [];
    return rows.flatMap(r => {
        if (!Array.isArray(r) || typeof r[0] !== 'number' || !Number.isFinite(r[0])) return [];
        const names = r.slice(1).filter((n): n is string => typeof n === 'string' && n.trim() !== '');
        return names.length ? [{km: r[0], names}] : [];
    });
}

const text = (v: unknown): v is string => typeof v === 'string' && v !== '';

function rowsOf(rows: unknown[]): EuArea[] {
    const out: EuArea[] = [];
    for (const r of rows) {
        if (!r || typeof r !== 'object') continue;
        const {id, name, lat, lon, country, tracked, towns, unnamed, near: town, slug, card, elev, status} = r as Record<string, unknown>;
        const called = typeof name === 'string' ? name.trim() : '';
        if (typeof id !== 'string' || !id || (!called && unnamed !== true)) continue;
        if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const near = townsOf(towns);
        out.push({id, name: called, lat, lon, country: typeof country === 'string' && country ? country : null,
            ...(typeof elev === 'number' && Number.isFinite(elev) ? {elev} : {}),
            ...(tracked === true ? {tracked} : {}), ...(near.length ? {towns: near} : {}),
            ...(unnamed === true ? {unnamed} : {}), ...(text(town) ? {near: town} : {}), ...(text(slug) ? {slug} : {}), ...(text(card) ? {card} : {}),
            ...(text(status) ? {status} : {})});
    }
    return out;
}

/** One row; null when it cannot be read. */
export const areaOf = (row: unknown): EuArea | null => rowsOf([row])[0] ?? null;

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
            if (area.unnamed) continue; // the resort has a name, so it is another place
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
 *  repeated name gets its country. `called`: what to call an area, for those without a name. */
export function searchOptions(track: Record<string, [number, number]>, eu: EuArea[], called: (a: EuArea) => string = a => a.name): Option[] {
    const same = sameAreas(track, eu);
    const taken = new Set(same.values());
    const others = eu.filter(a => !taken.has(a));
    const counts = new Map<string, number>();
    for (const n of [...Object.keys(track), ...others.map(called)]) counts.set(n, (counts.get(n) ?? 0) + 1);
    const own: Option[] = Object.entries(track)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, coords]) => {
            const area = same.get(name);
            return {value: name, label: name, coords, recorded: true, keys: [...new Set([name, area?.name ?? name].map(fold))],
                ...(area ? {id: area.id} : {}), ...(area?.country ? {country: area.country} : {}),
                ...(area?.towns ? {towns: area.towns} : {})};
        });
    const europe: Option[] = others.map(a => {
        const name = called(a);
        const label = (counts.get(name) ?? 0) > 1 && a.country ? `${name} (${a.country})` : name;
        return {value: `eu:${a.id}`, label, id: a.id, coords: [a.lat, a.lon], keys: [fold(label)],
            ...(a.country ? {country: a.country} : {}), ...(a.tracked ? {recorded: true as const} : {}),
            ...(a.towns ? {towns: a.towns} : {})};
    });
    return own.concat(europe);
}

/** The town that a query (folded) finds, by any of its names: the nearest that starts with it, else the
 *  nearest that has it somewhere. */
export function townFor(towns: Town[] | undefined, q: string): {name: string; km: number; starts: boolean} | null {
    let inside: {name: string; km: number; starts: boolean} | null = null;
    for (const {km, names} of towns ?? []) {
        for (const name of names) {
            const key = fold(name);
            if (key.startsWith(q)) return {name, km, starts: true};
            if (!inside && key.includes(q)) inside = {name, km, starts: false};
        }
    }
    return inside;
}

const AT_TOWN_KM = 5; // a ski area this close to a town is the town's own ...
const ELSEWHERE_KM = 50; // ... and an area this far from all of them only borrows the town's name

/** Is the query (folded) the whole name of a town that the ski area is at? */
const atTown = (o: Option, q: string): boolean => !!o.towns?.some(t => t.km <= AT_TOWN_KM && t.names.some(n => fold(n) === q));

const apartKm = (a: Option, b: Option): number =>
    Math.hypot((a.coords[0] - b.coords[0]) * 111.2, (a.coords[1] - b.coords[1]) * 111.2 * Math.cos(a.coords[0] * Math.PI / 180));

/** The options for a query: none typed gives the places picked last (`recent`, their values), then those somebody recorded in; else at most cap matches: those whose own
 *  name matches, prefix first, then those found by a town near them, nearest first, which carry that town. Once a town's whole name is typed, the areas at
 *  that town go before one far away with the name inside its own ("Kitzbühel": KitzSki, then a "Podgurski Kitzbühel"). */
export function matchOptions(options: Option[], query: string, cap = 50, recent: string[] = []): Option[] {
    const q = fold(query.trim());
    if (!q) {
        const last = recent.flatMap(v => options.filter(o => o.value === v).map(o => ({...o, recent: true as const})));
        return last.concat(options.filter(o => o.recorded && !recent.includes(o.value)).sort((a, b) => a.label.localeCompare(b.label)) as typeof last);
    }
    const prefix: Option[] = [], rest: Option[] = [], byTown: {option: Option; km: number; starts: boolean}[] = [];
    for (const o of options) {
        const keys = o.keys ?? [fold(o.label)];
        if (keys.some(k => k.startsWith(q))) prefix.push(o);
        else if (keys.some(k => k.includes(q))) rest.push(o);
        else {
            const town = townFor(o.towns, q);
            if (town) byTown.push({option: {...o, town: town.name}, km: town.km, starts: town.starts});
        }
    }
    byTown.sort((a, b) => Number(b.starts) - Number(a.starts) || a.km - b.km);
    const near = byTown.map(t => t.option);
    const here = near.filter(o => atTown(o, q));
    const elsewhere = new Set(here.length ? rest.filter(o => !townFor(o.towns, q) && here.every(h => apartKm(h, o) > ELSEWHERE_KM)) : []);
    if (!elsewhere.size) return prefix.concat(rest, near).slice(0, cap);
    return prefix.concat(rest.filter(o => !elsewhere.has(o)), here, [...elsewhere], near.filter(o => !here.includes(o))).slice(0, cap);
}

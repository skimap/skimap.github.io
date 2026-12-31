// The tile manifest (latest.json) written last by tools/build_tiles.py. Paths are relative to
// TILES_BASE. Keep in step with Manifest in tools/upload_r2.py.
import {fetchJson} from '../fetchTimeout'

export const TILES_BASE: string = (import.meta.env.VITE_TILES_BASE ?? 'https://tiles.siterkep.hu').replace(/\/+$/, '');

export interface Manifest {
    /** Raised when older apps cannot read the build's files any more; missing in builds from before it. */
    format?: number;
    version: string;
    tracks: string;
    descents: string;
    heat?: string;
    basemap?: string;
    /** The basemap's zooms up to REGION_MAX_ZOOM (style.ts) once more, in a small file that Cloudflare can keep. */
    basemaplow?: string;
    hillshade?: string;
    surface?: string;
    segments?: string;
    segstats?: string;
    routes?: string;
    /** routes-eu.json: the index of the per-area route files (routes/eu/<hash>.json), tools/europe_routes.py. */
    routeseu?: string;
    sun?: string;
    offline?: string;
    /** Every European OpenSkiData run with its terrain-model estimate (tools/europe.py). */
    europe?: string;
    /** The European ski areas: id, name, point, height, country. */
    areas?: string;
    /** sun.bin for every European ski area; areas without sun data yet have length 0. */
    suneu?: string;
    /** Tile template ({z}/{x}/{y}) of the European terrain-shading tiles, zooms 8–10. */
    euhillshade?: string;
    /** europe-status.json: which European areas have sun and terrain shading built. */
    eustatus?: string;
    /** resorts.json: what the page of each recorded ski area shows (tools/resorts.py). */
    resorts?: string;
    /** huts.json: the huts, bars and toilets beside the slopes (tools/huts.py). */
    huts?: string;
    /** studio.json: the hand-set slope grades the phone map fills in their grade colour. */
    studio?: string;
    /** map_data.json: the ski areas the archive names; the deploy takes the site's copy from here. */
    skiareas?: string;
    glyphs: string;
    sprite: string;
    built: string;
    /** When the tracks of this build left the day server. */
    exported?: string;
    /** The version "Back to the previous map" would go to; absent when there is none. */
    previous?: string;
    /** When an undo put this build back; automatic builds wait while it is set. */
    paused?: string;
}

const REQUIRED = ['version', 'tracks', 'descents', 'glyphs', 'sprite'] as const;

/** The newest file format this app reads. */
export const MANIFEST_FORMAT = 1;

/** The map is newer than this app. */
export class MapTooNew extends Error {}

const KEPT_KEY = 'skimap-manifest';

function readKept(): Manifest | null {
    try {
        const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEPT_KEY);
        const m = raw ? JSON.parse(raw) : null;
        return m && REQUIRED.every(key => typeof m[key] === 'string') ? m as Manifest : null;
    } catch {
        return null;
    }
}

function keep(m: Manifest): void {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(KEPT_KEY, JSON.stringify(m));
    } catch { /* keeping is best-effort */ }
}

/** The latest manifest; the last one kept is returned when the fetch fails (offline starts). */
export async function loadManifest(fetchFn: typeof fetch = fetch): Promise<Manifest> {
    return (await loadManifestInfo(fetchFn)).manifest;
}

/** How long latest.json may take: shorter when a kept manifest can stand in for it. */
const WAIT_MS = 15_000;
const WAIT_KEPT_MS = 5_000;

// latest.json is cached for 60 s at the edge; ask the browser to revalidate so a new build
// shows up within that minute. The service worker must never answer it from its own cache: then nobody could
// tell here that there is no network, and a saved area would be opened with a build it does not have.
const askLatest = (ms: number, fetchFn: typeof fetch) => fetchJson(`${TILES_BASE}/latest.json`, ms, {cache: 'no-cache'}, fetchFn);

function readManifest(json: unknown): Manifest {
    const m = json as Record<string, unknown>;
    for (const key of REQUIRED) {
        if (typeof m?.[key] !== 'string') throw new Error(`latest.json: missing ${key}`);
    }
    if (typeof m.format === 'number' && m.format > MANIFEST_FORMAT) throw new MapTooNew(`latest.json: format ${m.format}`);
    return m as unknown as Manifest;
}

/** The latest manifest, and nothing kept on the device: for a page inside another site. */
export const fetchManifest = async (fetchFn: typeof fetch = fetch): Promise<Manifest> => readManifest(await askLatest(WAIT_MS, fetchFn));

/** Like loadManifest, and says whether the manifest is the kept one because the network failed. */
export async function loadManifestInfo(fetchFn: typeof fetch = fetch): Promise<{manifest: Manifest; fromKept: boolean}> {
    const kept = readKept();
    let m: unknown;
    try {
        m = await askLatest(kept ? WAIT_KEPT_MS : WAIT_MS, fetchFn);
    } catch (err) {
        if (kept) return {manifest: kept, fromKept: true};
        throw err;
    }
    const manifest = readManifest(m);
    keep(manifest);
    return {manifest, fromKept: false};
}

/** The version of the build that cut the sections shown: an unchanged file keeps its address, so this can
 *  be older than manifest.version. null for an address of another form. */
export function sectionsVersion(path: string | undefined): string | null {
    return path?.match(/^v\/([^/]+)\/segments\.pmtiles$/)?.[1] ?? null;
}

/** Whether a decision or hide made on `made` speaks of the sections shown: `made` is the live `version`, or
 *  one from the build that cut the sections (`path`, manifest.segments) up to it, as those builds all showed
 *  the same ones (a version starts with its build time). A build in that range that was undone could have cut
 *  others: accepted. */
export function ofShownSections(made: string | null | undefined, version: string, path: string | undefined): boolean {
    const cut = sectionsVersion(path);
    return made === version || (!!made && cut !== null && cut <= made && made <= version);
}

export type PathKey = 'tracks' | 'descents' | 'heat' | 'basemap' | 'basemaplow' | 'hillshade' | 'surface' | 'segments' | 'segstats' | 'routes' | 'routeseu' | 'sun' | 'offline' | 'europe' | 'areas' | 'suneu' | 'eustatus' | 'resorts' | 'huts' | 'studio' | 'glyphs' | 'sprite';

export function tileUrl(m: Manifest, key: PathKey): string {
    const path = m[key];
    if (!path) throw new Error(`manifest has no ${key}`);
    const plain = `${TILES_BASE}/${path}`;
    return path.endsWith('.pmtiles') ? `pmtiles://${plain}` : plain;
}

// Reader for sun.bin (layout: tools/sun_format.py): "SKSN", format byte, 3 zero bytes, u32 LE directory
// length, the JSON directory, then one gzip block per resort. Blocks are fetched by HTTP Range.
import {DIRS} from './light'

export interface SunResortInfo {
    name: string; lat: number; lon: number; elev: number; tz: string; trees: boolean;
    bbox: [number, number, number, number]; spacing: number; samples: number; offset: number; length: number;
    /** Only on a kept recent block: it is a track resort's (sun.bin). */
    track?: boolean;
}
export interface SunDirectory { resorts: SunResortInfo[]; blocksStart: number }
/** A routes.json edge and its run of samples: samples [start, start + count) in the block. */
export interface SunEdge { id: number; name: string | null; start: number; count: number }
export interface SunBlock {
    info: SunResortInfo; edges: SunEdge[]; lon: Float64Array; lat: Float64Array;
    aspect: Uint8Array; horizon: Uint8Array; // horizon: n * DIRS half degrees, sample-major
    /** The block as stored, for keeping it. */
    gz?: Uint8Array;
}

const HEADER = 12;
const FORMAT = 1;
export const FLAT_ASPECT = 255;
/** First Range request: covers the directory of any realistic file in one round trip. */
const HEAD_BYTES = 16384;

/** The directory from the first bytes of the file, or the total number of bytes needed to read it. */
export function parseDirectory(head: Uint8Array): SunDirectory | {need: number} {
    if (head.length < HEADER) return {need: HEADER};
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (String.fromCharCode(head[0], head[1], head[2], head[3]) !== 'SKSN') throw new Error('not a sun.bin file');
    if (head[4] !== FORMAT) throw new Error(`unsupported sun.bin format ${head[4]}`);
    const need = HEADER + view.getUint32(8, true);
    if (head.length < need) return {need};
    const dir = JSON.parse(new TextDecoder().decode(head.subarray(HEADER, need)));
    return {resorts: dir.resorts as SunResortInfo[], blocksStart: need};
}

async function gunzip(gz: Uint8Array): Promise<Uint8Array> {
    const stream = new DecompressionStream('gzip');
    const writer = stream.writable.getWriter();
    void writer.write(gz as Uint8Array<ArrayBuffer>).then(() => writer.close()).catch(() => {});
    return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function decodeBlock(gz: Uint8Array, info: SunResortInfo): Promise<SunBlock> {
    const raw = await gunzip(gz);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const jsonLen = view.getUint32(0, true);
    const meta = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + jsonLen))) as {names: string[]; edges: number[][]};
    let p = 4 + jsonLen;
    const n = view.getUint32(p, true);
    p += 4;
    const [w, s, e, north] = info.bbox;
    const lon = new Float64Array(n);
    const lat = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        lon[i] = w + view.getUint16(p + 2 * i, true) / 65535 * (e - w);
        lat[i] = s + view.getUint16(p + 2 * n + 2 * i, true) / 65535 * (north - s);
    }
    p += 4 * n;
    const aspect = raw.slice(p, p + n);
    p += n;
    const horizon = raw.slice(p, p + n * DIRS);
    let start = 0;
    const edges = meta.edges.map(([id, nameIdx, count]) => {
        const edge: SunEdge = {id, name: nameIdx >= 0 ? meta.names[nameIdx] : null, start, count};
        start += count;
        return edge;
    });
    return {info, edges, lon, lat, aspect, horizon, gz};
}

/** Aspect in degrees clockwise from north; null for flat ground. */
export function aspectDeg(v: number): number | null {
    return v === FLAT_ASPECT ? null : v * 360 / 255;
}

const rad = (d: number) => d * Math.PI / 180;

/** The resort whose centre is nearest to the point, if within maxKm. */
export function pickResort(dir: SunDirectory, lat: number, lon: number, maxKm = 40): SunResortInfo | null {
    let best: SunResortInfo | null = null;
    let bestKm = maxKm;
    for (const r of dir.resorts) {
        const a = Math.sin(rad(r.lat - lat) / 2) ** 2
            + Math.cos(rad(lat)) * Math.cos(rad(r.lat)) * Math.sin(rad(r.lon - lon) / 2) ** 2;
        const km = 2 * 6371 * Math.asin(Math.sqrt(a));
        if (km <= bestKm) { best = r; bestKm = km; }
    }
    return best;
}

/** Cache key of a part: the directory or one resort's block. */
export function sunKey(url: string, part: 'dir' | string): string {
    return part === 'dir' ? `${url}?part=dir` : `${url}?part=${encodeURIComponent(part)}`;
}

export interface SunDeps { fetch: typeof fetch; cache: Pick<Cache, 'match' | 'put'> | undefined }

async function cached(url: string, part: string, deps: SunDeps): Promise<Uint8Array | null> {
    try {
        const hit = await deps.cache?.match(sunKey(url, part));
        return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
    } catch {
        return null;
    }
}

/** Bytes [from, to] of the file. A server that ignores Range answers 200 with everything: sliced here. */
async function fetchRange(url: string, from: number, to: number, deps: SunDeps): Promise<Uint8Array> {
    const res = await deps.fetch(url, {headers: {Range: `bytes=${from}-${to}`}});
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    return res.status === 200 ? bytes.slice(from, to + 1) : bytes;
}

/** The header and directory bytes (12 + dirLen), from the cache or by Range. */
async function directoryBytes(url: string, deps: SunDeps): Promise<Uint8Array> {
    const hit = await cached(url, 'dir', deps);
    if (hit) return hit;
    let head = await fetchRange(url, 0, HEAD_BYTES - 1, deps);
    const parsed = parseDirectory(head);
    if ('need' in parsed && parsed.need > head.length) {
        const rest = await fetchRange(url, head.length, parsed.need - 1, deps);
        const all = new Uint8Array(head.length + rest.length);
        all.set(head);
        all.set(rest, head.length);
        head = all;
    }
    const need = 'need' in parsed ? parsed.need : parsed.blocksStart;
    return head.slice(0, need);
}

function directoryOf(bytes: Uint8Array): SunDirectory {
    const dir = parseDirectory(bytes);
    if ('need' in dir) throw new Error('sun.bin directory is incomplete');
    return dir;
}

export async function loadSunDirectory(url: string, deps: SunDeps): Promise<SunDirectory> {
    return directoryOf(await directoryBytes(url, deps));
}

function infoOf(dir: SunDirectory, name: string): SunResortInfo {
    const info = dir.resorts.find(r => r.name === name);
    if (!info) throw new Error(`no sun data for ${name}`);
    return info;
}

async function blockBytes(url: string, dir: SunDirectory, info: SunResortInfo, deps: SunDeps, useCache = true): Promise<Uint8Array> {
    const hit = useCache ? await cached(url, info.name, deps) : null;
    if (hit) return hit;
    const from = dir.blocksStart + info.offset;
    return fetchRange(url, from, from + info.length - 1, deps);
}

/** One build's block: a cached part that does not decode is dropped for the network's copy. */
async function blockOf(url: string, dir: SunDirectory, name: string, deps: SunDeps): Promise<SunBlock> {
    const info = infoOf(dir, name);
    try {
        return await decodeBlock(await blockBytes(url, dir, info, deps), info);
    } catch (err) {
        if (!await cached(url, name, deps)) throw err;
        return decodeBlock(await blockBytes(url, dir, info, deps, false), info);
    }
}

/** The resort's block from `url`. When that build has no usable copy (cache miss and no network, or no such
 *  resort), each of `fallbackUrls` is tried with its own directory: offsets and bbox belong to a build. */
export async function loadSunBlock(
    url: string, dir: SunDirectory, name: string, deps: SunDeps, fallbackUrls: string[] = [],
): Promise<SunBlock> {
    try {
        return await blockOf(url, dir, name, deps);
    } catch (err) {
        for (const other of new Set(fallbackUrls)) {
            if (other === url) continue;
            try {
                return await blockOf(other, await loadSunDirectory(other, deps), name, deps);
            } catch { /* next build */ }
        }
        throw err;
    }
}

const keep = (bytes: Uint8Array) => new Response(bytes as Uint8Array<ArrayBuffer>, {status: 200});

/** Stores the directory and the resort's block in the cache (each as a 200 response: the Cache API
 *  refuses 206) and returns the bytes stored. Nothing is stored when the fetch fails. */
export async function saveSun(url: string, name: string, deps: SunDeps): Promise<number> {
    const dirBytes = await directoryBytes(url, deps);
    const dir = directoryOf(dirBytes);
    const info = infoOf(dir, name);
    const block = await blockBytes(url, dir, info, deps);
    if (deps.cache) {
        await deps.cache.put(sunKey(url, 'dir'), keep(dirBytes));
        await deps.cache.put(sunKey(url, name), keep(block));
    }
    return dirBytes.length + block.length;
}

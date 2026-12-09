import {describe, expect, it} from 'vitest'
import {
    aspectDeg, decodeBlock, loadSunBlock, loadSunDirectory, parseDirectory, pickResort, saveSun, sunKey,
    type SunDeps, type SunDirectory,
} from './format'

// node:fs is imported by a variable name because the project has no node typings.
const NODE_FS = 'node:fs';
const fs = await import(/* @vite-ignore */ NODE_FS);
const bytes = new Uint8Array(fs.readFileSync(new URL('./testdata/sun-small.bin', import.meta.url)));
const expected = JSON.parse(fs.readFileSync(new URL('./testdata/sun-small.expected.json', import.meta.url), 'utf8'));
const URL_ = 'https://tiles.example/v/1/sun.bin';

function directory(): SunDirectory {
    const dir = parseDirectory(bytes);
    if ('need' in dir) throw new Error('fixture directory incomplete');
    return dir;
}

function fakeFetch(opts: {ignoreRange?: boolean} = {}) {
    const ranges: string[] = [];
    const fn = (async (_url: unknown, init?: RequestInit) => {
        const range = new Headers(init?.headers).get('Range');
        if (range) ranges.push(range);
        const m = range && /^bytes=(\d+)-(\d+)$/.exec(range);
        if (!m || opts.ignoreRange) return new Response(bytes.slice(), {status: 200});
        return new Response(bytes.slice(+m[1], +m[2] + 1), {status: 206});
    }) as typeof fetch;
    return {fn, ranges};
}

function fakeCache() {
    const map = new Map<string, Uint8Array>();
    const cache: SunDeps['cache'] = {
        match: async req => {
            const hit = map.get(typeof req === 'string' ? req : (req as Request).url);
            return hit ? new Response(hit.slice(), {status: 200}) : undefined;
        },
        put: async (req, res) => {
            if (res.status !== 200) throw new TypeError('Partial response (status code 206) is unsupported');
            map.set(typeof req === 'string' ? req : (req as Request).url, new Uint8Array(await res.arrayBuffer()));
        },
    };
    return {cache, map};
}

const offlineFetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;

describe('parseDirectory', () => {
    it('lists the resorts of the golden file', () => {
        const dir = directory();
        expect(dir.resorts.map(r => r.name)).toEqual(['Testberg', 'Zweiberg']);
        for (const [i, want] of expected.resorts.entries()) {
            const got = dir.resorts[i];
            expect(got).toMatchObject({
                name: want.name, lat: want.lat, lon: want.lon, elev: want.elev, tz: want.tz, trees: want.trees,
                bbox: want.bbox, spacing: want.spacing, samples: want.samples,
            });
        }
        const dirLen = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
        expect(dir.blocksStart).toBe(12 + dirLen);
    });
    it('says how many bytes it needs when the head is short', () => {
        const dirLen = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
        expect(parseDirectory(bytes.subarray(0, 12))).toEqual({need: 12 + dirLen});
        expect(parseDirectory(bytes.subarray(0, 20))).toEqual({need: 12 + dirLen});
        expect(parseDirectory(bytes.subarray(0, 10))).toEqual({need: 12});
    });
    it('rejects other files', () => {
        expect(() => parseDirectory(new Uint8Array(16))).toThrow(/sun\.bin/);
    });
});

describe('decodeBlock', () => {
    it('reproduces the golden resorts', async () => {
        const dir = directory();
        for (const [i, want] of expected.resorts.entries()) {
            const info = dir.resorts[i];
            const from = dir.blocksStart + info.offset;
            const block = await decodeBlock(bytes.slice(from, from + info.length), info);
            expect(block.lon).toHaveLength(want.samples);
            want.lons.forEach((v: number, k: number) => expect(block.lon[k]).toBeCloseTo(v, 6));
            want.lats.forEach((v: number, k: number) => expect(block.lat[k]).toBeCloseTo(v, 6));
            expect([...block.aspect]).toEqual(want.aspect);
            expect([...block.horizon]).toEqual(want.horizon.flat());
            let start = 0;
            const edges = want.edges.map(([id, nameIdx, count]: number[]) => {
                const e = {id, name: nameIdx >= 0 ? want.names[nameIdx] : null, start, count};
                start += count;
                return e;
            });
            expect(block.edges).toEqual(edges);
        }
    });
    it('keeps the unnamed edge as null', async () => {
        const dir = directory();
        const info = dir.resorts[0];
        const block = await decodeBlock(bytes.slice(dir.blocksStart + info.offset, dir.blocksStart + info.offset + info.length), info);
        expect(block.edges[1]).toMatchObject({name: null, start: 3, count: 2});
    });
});

describe('helpers', () => {
    it('aspectDeg', () => {
        expect(aspectDeg(255)).toBeNull();
        expect(Math.abs(aspectDeg(64)! - 90)).toBeLessThan(0.5);
    });
    it('pickResort takes the nearest centre within range', () => {
        const dir = directory();
        expect(pickResort(dir, 47.27, 11.40)).toBeNull(); // about 54 km from Testberg
        expect(pickResort(dir, 47.21, 12.11)?.name).toBe('Testberg');
        expect(pickResort(dir, 40, 0)).toBeNull();
    });
    it('sunKey is URL safe', () => {
        expect(sunKey(URL_, 'dir')).toBe(`${URL_}?part=dir`);
        const key = sunKey(URL_, 'Kaprun - Kitzsteinhorn/Maiskogel');
        expect(key).toBe(`${URL_}?part=Kaprun%20-%20Kitzsteinhorn%2FMaiskogel`);
        expect(new URL(key).searchParams.get('part')).toBe('Kaprun - Kitzsteinhorn/Maiskogel');
    });
});

describe('loaders', () => {
    it('issues one Range request for the directory and one for the block', async () => {
        const {fn, ranges} = fakeFetch();
        const deps: SunDeps = {fetch: fn, cache: undefined};
        const dir = await loadSunDirectory(URL_, deps);
        const block = await loadSunBlock(URL_, dir, 'Zweiberg', deps);
        const info = dir.resorts[1];
        expect(ranges).toEqual([
            'bytes=0-16383',
            `bytes=${dir.blocksStart + info.offset}-${dir.blocksStart + info.offset + info.length - 1}`,
        ]);
        expect(block.aspect[0]).toBe(192);
    });
    it('fetches the rest of a directory larger than the first range', async () => {
        // a valid directory of exactly 20000 bytes in total
        const body = JSON.stringify({resorts: [], pad: ''});
        const fill = 20000 - 12 - body.length;
        const text = JSON.stringify({resorts: [], pad: 'x'.repeat(fill)});
        const file = new Uint8Array(12 + text.length);
        file.set(bytes.subarray(0, 12));
        new DataView(file.buffer).setUint32(8, text.length, true);
        file.set(new TextEncoder().encode(text), 12);
        const ranges: string[] = [];
        const fn = (async (_u: unknown, init?: RequestInit) => {
            const range = new Headers(init?.headers).get('Range')!;
            ranges.push(range);
            const m = /^bytes=(\d+)-(\d+)$/.exec(range)!;
            return new Response(file.slice(+m[1], +m[2] + 1), {status: 206});
        }) as typeof fetch;
        const dir = await loadSunDirectory(URL_, {fetch: fn, cache: undefined});
        expect(dir.blocksStart).toBe(file.length);
        expect(ranges).toEqual(['bytes=0-16383', `bytes=16384-${file.length - 1}`]);
    });
    it('works offline once saveSun has stored the parts', async () => {
        const {cache, map} = fakeCache();
        const stored = await saveSun(URL_, 'Testberg', {fetch: fakeFetch().fn, cache});
        const dir0 = directory();
        expect(stored).toBe(dir0.blocksStart + dir0.resorts[0].length);
        expect([...map.keys()].sort()).toEqual([sunKey(URL_, 'dir'), sunKey(URL_, 'Testberg')].sort());
        const deps: SunDeps = {fetch: offlineFetch, cache};
        const dir = await loadSunDirectory(URL_, deps);
        const block = await loadSunBlock(URL_, dir, 'Testberg', deps);
        expect([...block.aspect]).toEqual(expected.resorts[0].aspect);
    });
    it('decodes a 200 answer to a Range request by slicing', async () => {
        const deps: SunDeps = {fetch: fakeFetch({ignoreRange: true}).fn, cache: undefined};
        const dir = await loadSunDirectory(URL_, deps);
        expect(dir.resorts).toHaveLength(2);
        const block = await loadSunBlock(URL_, dir, 'Zweiberg', deps);
        expect([...block.aspect]).toEqual(expected.resorts[1].aspect);
    });
    it('rejects when the fetch fails and nothing is cached', async () => {
        const deps: SunDeps = {fetch: offlineFetch, cache: fakeCache().cache};
        await expect(loadSunDirectory(URL_, deps)).rejects.toThrow();
        await expect(saveSun(URL_, 'Testberg', deps)).rejects.toThrow();
    });
    it('rejects an unknown resort', async () => {
        const deps: SunDeps = {fetch: fakeFetch().fn, cache: undefined};
        await expect(loadSunBlock(URL_, directory(), 'Nope', deps)).rejects.toThrow(/Nope/);
    });
    it('loads a saved resort from an older build when the current build has no cached copy', async () => {
        // Kaprun saved on Monday (build X), Soelden on Wednesday (build Y): the manifest in use is Y.
        const X = 'https://tiles.example/v/X/sun.bin';
        const Y = 'https://tiles.example/v/Y/sun.bin';
        const {cache} = fakeCache();
        await saveSun(X, 'Testberg', {fetch: fakeFetch().fn, cache});
        await saveSun(Y, 'Zweiberg', {fetch: fakeFetch().fn, cache});
        const deps: SunDeps = {fetch: offlineFetch, cache};
        const dirY = await loadSunDirectory(Y, deps);
        await expect(loadSunBlock(Y, dirY, 'Testberg', deps)).rejects.toThrow();
        const block = await loadSunBlock(Y, dirY, 'Testberg', deps, [Y, X]);
        expect([...block.aspect]).toEqual(expected.resorts[0].aspect);
    });
    it('falls back to the network when a cached part is corrupt', async () => {
        const {cache, map} = fakeCache();
        await saveSun(URL_, 'Testberg', {fetch: fakeFetch().fn, cache});
        map.set(sunKey(URL_, 'Testberg'), new Uint8Array([1, 2, 3, 4]));
        const deps: SunDeps = {fetch: fakeFetch().fn, cache};
        const block = await loadSunBlock(URL_, directory(), 'Testberg', deps);
        expect([...block.aspect]).toEqual(expected.resorts[0].aspect);
    });
    it('tries the next fallback when one build is corrupt or unreachable', async () => {
        const X = 'https://tiles.example/v/X/sun.bin';
        const {cache, map} = fakeCache();
        await saveSun(X, 'Testberg', {fetch: fakeFetch().fn, cache});
        const deps: SunDeps = {fetch: offlineFetch, cache};
        const block = await loadSunBlock(URL_, directory(), 'Testberg', deps, ['https://tiles.example/v/none/sun.bin', X]);
        expect(block.info.name).toBe('Testberg');
        map.set(sunKey(X, 'Testberg'), new Uint8Array([9]));
        await expect(loadSunBlock(URL_, directory(), 'Testberg', deps, [X])).rejects.toThrow();
    });
});

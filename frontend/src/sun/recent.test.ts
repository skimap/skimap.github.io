import {describe, expect, it} from 'vitest'
import {keepRecent, recentBlock, recentSuns, RECENT_MAX, type RecentCache} from './recent'
import {parseDirectory, type SunDirectory, type SunResortInfo} from './format'

const NODE_FS = 'node:fs';
const fs = await import(/* @vite-ignore */ NODE_FS);
const bytes = new Uint8Array(fs.readFileSync(new URL('./testdata/sun-small.bin', import.meta.url)));
const dir = parseDirectory(bytes) as SunDirectory;
const real = dir.resorts[0];
const gz = bytes.slice(dir.blocksStart + real.offset, dir.blocksStart + real.offset + real.length);

export function fakeRecentCache() {
    const map = new Map<string, {body: Uint8Array; headers: [string, string][]}>();
    const cache: RecentCache = {
        match: async req => {
            const hit = map.get(req as string);
            return hit && new Response(hit.body.slice(), {headers: hit.headers});
        },
        put: async (req, res) => { map.set(req as string, {body: new Uint8Array(await res.arrayBuffer()), headers: [...res.headers]}); },
        delete: async req => map.delete(req as string),
        keys: async () => [...map.keys()].map(url => ({url}) as Request),
    };
    return {cache, map};
}

const info = (name: string): SunResortInfo => ({...real, name});
const names = async (cache: RecentCache) => (await recentSuns(cache)).map(r => r.info.name);

describe('recent sun blocks', () => {
    it('keeps the last ten, newest first', async () => {
        const {cache, map} = fakeRecentCache();
        for (let i = 0; i < RECENT_MAX + 1; i++) await keepRecent(info(`R${i}`), gz, cache, i);
        expect(await names(cache)).toEqual(['R10', 'R9', 'R8', 'R7', 'R6', 'R5', 'R4', 'R3', 'R2', 'R1']);
        expect(map.size).toBe(RECENT_MAX);
    });
    it('moves one looked at again to the front', async () => {
        const {cache} = fakeRecentCache();
        await keepRecent(info('a'), gz, cache, 1);
        await keepRecent(info('b'), gz, cache, 2);
        await keepRecent(info('a'), gz, cache, 3);
        expect(await recentSuns(cache)).toEqual([{info: info('a'), at: 3}, {info: info('b'), at: 2}]);
    });
    it('takes names with any character and hands the block back', async () => {
        const {cache} = fakeRecentCache();
        const odd = info('Kaprun - Kitzsteinhorn/Maiskogel – Ötz?#%');
        await keepRecent(odd, gz, cache, 1);
        const block = await recentBlock(odd, cache);
        expect(block?.info).toEqual(odd);
        expect(block?.lon.length).toBeGreaterThan(0);
        expect(await recentBlock(info('never'), cache)).toBeNull();
    });
    it('skips a broken entry', async () => {
        const {cache, map} = fakeRecentCache();
        await keepRecent(info('good'), gz, cache, 1);
        await keepRecent(info('bad block'), new Uint8Array([1, 2, 3]), cache, 2);
        map.set('https://recent.skimap.invalid/sun/x', {body: gz, headers: [['x-sun-info', '%7Bnot json'], ['x-sun-at', '9']]});
        map.set('https://recent.skimap.invalid/sun/y', {body: gz, headers: []});
        expect(await names(cache)).toEqual(['bad block', 'good']);
        expect(await recentBlock(info('bad block'), cache)).toBeNull();
    });
});

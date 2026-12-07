import 'fake-indexeddb/auto'
import {describe, expect, it, vi} from 'vitest'
import {currentAlternatives, fetchTile, tileProtocol, tileStore} from './runtime'

describe('fetchTile', () => {
    it('removes its abort listener from the shared signal once settled', async () => {
        const signal = new AbortController().signal;
        const add = vi.spyOn(signal, 'addEventListener');
        const remove = vi.spyOn(signal, 'removeEventListener');
        const tilev4 = vi.spyOn(tileProtocol, 'tilev4');
        tilev4.mockResolvedValueOnce({data: new Uint8Array([1])} as never);
        tilev4.mockRejectedValueOnce(new Error('boom'));
        await fetchTile('https://t/a.pmtiles', 1, 0, 0, signal);
        await fetchTile('https://t/a.pmtiles', 1, 0, 1, signal).catch(() => {});
        expect(add).toHaveBeenCalledTimes(2);
        expect(remove).toHaveBeenCalledTimes(2);
        for (const [i, call] of add.mock.calls.entries()) expect(remove.mock.calls[i][1]).toBe(call[1]);
    });
});

describe('alternatives', () => {
    it('follow the saved areas after every write and delete', async () => {
        const store = (await tileStore)!;
        const rec = (name: string, tracks: string, savedAt: number) => ({
            name, version: 'v', manifest: {} as never, archives: {tracks}, total: 0, stored: 0, bytes: 0, savedAt, complete: true,
        });
        await store.putArea(rec('A', 'https://t/old/tracks.pmtiles', 1));
        await store.putArea(rec('B', 'https://t/new/tracks.pmtiles', 2));
        expect(currentAlternatives('https://t/new/tracks.pmtiles')).toEqual(['https://t/old/tracks.pmtiles']);
        await store.deleteArea('A');
        expect(currentAlternatives('https://t/new/tracks.pmtiles')).toEqual([]);
    });
});

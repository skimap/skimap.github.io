import 'fake-indexeddb/auto'
import {describe, expect, it, vi} from 'vitest'
import {fetchTile, tileProtocol} from './runtime'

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

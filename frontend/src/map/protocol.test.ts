import {describe, expect, it} from 'vitest'
import {isMissingTile, pmtilesProtocol} from './protocol'

const params = {url: 'pmtiles://https://t/heat.pmtiles/13/4384/2876', type: 'image' as const};

describe('pmtilesProtocol', () => {
    it('passes tiles through', async () => {
        const data = new Uint8Array([1, 2]);
        const handler = pmtilesProtocol({tilev4: async () => ({data})});
        expect((await handler(params, new AbortController())).data).toBe(data);
    });
    it('turns a missing raster tile into an error MapLibre can finish on', async () => {
        const handler = pmtilesProtocol({tilev4: async () => ({data: null})});
        const err = await handler(params, new AbortController()).catch(e => e);
        expect(err).toBeInstanceOf(Error);
        expect(isMissingTile(err)).toBe(true);
    });
    it('keeps an empty vector tile', async () => {
        const data = new Uint8Array();
        const handler = pmtilesProtocol({tilev4: async () => ({data})});
        expect((await handler(params, new AbortController())).data).toBe(data);
    });
    it('leaves other errors alone', () => {
        expect(isMissingTile(new Error('Bad response code: 500'))).toBe(false);
        expect(isMissingTile(undefined)).toBe(false);
    });
    it('counts a 404 for a European terrain tile not rendered yet as missing, and no other 404', () => {
        const ajax = (status: number, url: string) => Object.assign(new Error('AJAXError'), {status, url});
        expect(isMissingTile(ajax(404, 'https://t/europe/hillshade/v1/10/544/359.png'))).toBe(true);
        expect(isMissingTile(ajax(500, 'https://t/europe/hillshade/v1/10/544/359.png'))).toBe(false);
        expect(isMissingTile(ajax(404, 'https://t/v/v1/descents.json'))).toBe(false);
    });
});

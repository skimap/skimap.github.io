// The pmtiles protocol for MapLibre, with one fix: for a tile a raster archive does not hold
// (the renderer skips empty tiles, the hillshade covers only the resorts), pmtiles answers
// {data: null}, and MapLibre's raster loader then waits for that tile forever, so the map never
// becomes idle. An error instead lets MapLibre mark the tile done and draw nothing there.
import type {AddProtocolAction} from 'maplibre-gl'

const MISSING = 'pmtiles: no tile at ';

interface TileSource {
    tilev4: (params: Parameters<AddProtocolAction>[0], abort: AbortController) =>
        Promise<{ data: unknown; cacheControl?: string; expires?: string }>;
}

export function pmtilesProtocol(protocol: TileSource): AddProtocolAction {
    return async (params, abort) => {
        const res = await protocol.tilev4(params, abort);
        if (res.data === null || res.data === undefined) throw missingTile(params.url);
        return res as Awaited<ReturnType<AddProtocolAction>>;
    };
}

export function missingTile(url: string): Error {
    return new Error(MISSING + url);
}

/** Also a 404 for a European terrain tile (europe/hillshade/...): they are rendered a batch per build. */
export function isMissingTile(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const {status, url} = err as Error & {status?: number; url?: string};
    return err.message.startsWith(MISSING) || (status === 404 && !!url?.includes('/europe/hillshade/'));
}

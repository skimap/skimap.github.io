// A source whose description never arrived draws nothing, and MapLibre never asks for it again.
// This asks again, for as long as the map is open: after a few pauses, and at once when the connection returns.
import type maplibregl from 'maplibre-gl'

/** The pauses before a dead source is asked for again; the last one repeats. */
export const REVIVE_MS = [10_000, 30_000, 60_000];

type Handler = Parameters<maplibregl.Map['on']>[1];

/** Starts watching the map's sources; the result stops it. */
export function reviveSources(map: Pick<maplibregl.Map, 'on' | 'off' | 'getSource'>,
                              target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    const tries = new Map<string, number>();

    /** The source, if it is one that reads its description from a url. */
    const described = (id: string) => {
        const s = map.getSource(id) as {url?: unknown; setUrl?: (url: string) => unknown} | undefined;
        return s && typeof s.url === 'string' && typeof s.setUrl === 'function' ? s as {url: string; setUrl: (url: string) => unknown} : null;
    };
    const askAgain = (id: string) => {
        clearTimeout(waiting.get(id));
        waiting.delete(id);
        const source = described(id); // looked up now: a new style may have replaced it
        source?.setUrl(source.url);
    };
    // An error with a tile is about that tile only.
    const onError = ((e: {sourceId?: string; tile?: unknown}) => {
        const id = e.sourceId;
        if (!id || e.tile || waiting.has(id) || !described(id)) return;
        const n = tries.get(id) ?? 0;
        tries.set(id, n + 1);
        waiting.set(id, setTimeout(() => askAgain(id), REVIVE_MS[Math.min(n, REVIVE_MS.length - 1)]));
    }) as Handler;
    const onData = ((e: {sourceId?: string; sourceDataType?: string}) => {
        if (!e.sourceId || e.sourceDataType !== 'metadata') return;
        clearTimeout(waiting.get(e.sourceId));
        waiting.delete(e.sourceId);
        tries.delete(e.sourceId);
    }) as Handler;
    const onOnline = () => { for (const id of [...waiting.keys()]) askAgain(id); };

    map.on('error', onError);
    map.on('sourcedata', onData);
    target.addEventListener('online', onOnline);
    return () => {
        map.off('error', onError);
        map.off('sourcedata', onData);
        target.removeEventListener('online', onOnline);
        for (const timer of waiting.values()) clearTimeout(timer);
        waiting.clear();
    };
}

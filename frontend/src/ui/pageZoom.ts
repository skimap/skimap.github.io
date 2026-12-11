// Only the map zooms. iOS Safari ignores user-scalable=no and still zooms the whole page on a pinch,
// so the pinch gesture events are cancelled everywhere except on the map, which pinches with touch events.
export const MAP_SELECTOR = '.maplibregl-canvas-container';

/** Whether a pinch that began on this target must not zoom the page. */
export function blocksPageZoom(target: EventTarget | null): boolean {
    const el = target as {closest?: (s: string) => unknown} | null;
    return !(el && typeof el.closest === 'function' && el.closest(MAP_SELECTOR));
}

/** Install the iOS pinch guard on the document; returns a function that removes it. */
export function blockPageZoom(doc: Document = document): () => void {
    const stop = (e: Event) => { if (blocksPageZoom(e.target)) e.preventDefault(); };
    const events = ['gesturestart', 'gesturechange', 'gestureend'];
    for (const ev of events) doc.addEventListener(ev, stop, {passive: false});
    return () => { for (const ev of events) doc.removeEventListener(ev, stop); };
}

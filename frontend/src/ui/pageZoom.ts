// The map zooms, and so does a sheet that is open (small print can be enlarged by pinching). A pinch on the bars and
// buttons over the map does nothing: the controls would slide off the screen. iOS Safari zooms the whole page on any
// pinch, so there its gesture events are cancelled.
export const MAP_SELECTOR = '.maplibregl-canvas-container';

/** Whether a pinch that began on this target must not zoom the page. A page zoomed already can always be zoomed back. */
export function blocksPageZoom(target: EventTarget | null, zoomed = false): boolean {
    const el = target as {closest?: (s: string) => unknown} | null;
    return !zoomed && !(el && typeof el.closest === 'function' && el.closest(`${MAP_SELECTOR}, [role="dialog"]`));
}

const scale = () => window.visualViewport?.scale ?? 1;

/** Install the iOS pinch guard on the document; returns a function that removes it. */
export function blockPageZoom(doc: Document = document): () => void {
    const stop = (e: Event) => { if (blocksPageZoom(e.target, scale() > 1.01)) e.preventDefault(); };
    const events = ['gesturestart', 'gesturechange', 'gestureend'];
    for (const ev of events) doc.addEventListener(ev, stop, {passive: false});
    return () => { for (const ev of events) doc.removeEventListener(ev, stop); };
}

/** After a sheet closes, a page still zoomed in goes back to its normal size. Browsers do that when the zoom is
 *  forbidden for a moment. */
export function endPageZoom(doc: Document = document): void {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta || scale() <= 1.01) return;
    const normal = meta.content;
    meta.content = `${normal}, maximum-scale=1`;
    window.setTimeout(() => { meta.content = normal; }, 300);
}

// MapLibre opens its compact attribution at load and closes it only on the first drag, which on a phone
// leaves a wide credit strip over the controls. It stays open for a few seconds, then waits on the info button until
// the person opens it. A laptop has room for the credits all the time (see fullCredits).
const SHOW = 'maplibregl-compact-show';

export interface ClassBox { classList: { contains(c: string): boolean; remove(c: string): void } }

/** Close an open compact attribution. Returns whether it was open. */
export function collapseAttribution(el: ClassBox): boolean {
    if (!el.classList.contains(SHOW)) return false;
    el.classList.remove(SHOW);
    return true;
}

/** How long the credits stand open at the start. */
export const CREDITS_MS = 6000;

/** Whether the screen has room for the credits all the time. */
export const fullCredits = (width: number): boolean => width >= 1024;

/** After the first seconds, keep the map's attribution collapsed until the person taps its button; after that it is theirs,
 * except that map movement and taps on the map close it again. Returns a cleanup function. */
export function startCollapsed(container: HTMLElement, onMapUse: (close: () => void) => () => void, shownMs = CREDITS_MS): () => void {
    const el = container.querySelector('.maplibregl-ctrl-attrib') as HTMLElement | null;
    if (!el) return () => {};
    let opened = shownMs > 0;
    const first = window.setTimeout(() => { opened = false; collapseAttribution(el); }, shownMs);
    // Capture phase: this must run before MapLibre's own toggle, whose class change the observer sees at once.
    const onButton = (e: Event) => { if ((e.target as Element).closest('.maplibregl-ctrl-attrib-button')) { opened = true; window.clearTimeout(first); } };
    el.addEventListener('click', onButton, true);
    const watch = new MutationObserver(() => { if (!opened) collapseAttribution(el); });
    watch.observe(el, {attributes: true, attributeFilter: ['class']});
    if (!opened) collapseAttribution(el);
    const unuse = onMapUse(() => { opened = false; collapseAttribution(el); });
    return () => { window.clearTimeout(first); el.removeEventListener('click', onButton, true); watch.disconnect(); unuse(); };
}

// MapLibre opens its compact attribution at load and closes it only on the first drag, which on a phone
// leaves a wide credit strip over the controls. Keep it on the info button until the person opens it.
const SHOW = 'maplibregl-compact-show';

export interface ClassBox { classList: { contains(c: string): boolean; remove(c: string): void } }

/** Close an open compact attribution. Returns whether it was open. */
export function collapseAttribution(el: ClassBox): boolean {
    if (!el.classList.contains(SHOW)) return false;
    el.classList.remove(SHOW);
    return true;
}

/** Keep the map's attribution collapsed until the person taps its button; after that it is theirs,
 * except that map movement and taps on the map close it again. Returns a cleanup function. */
export function startCollapsed(container: HTMLElement, onMapUse: (close: () => void) => () => void): () => void {
    const el = container.querySelector('.maplibregl-ctrl-attrib') as HTMLElement | null;
    if (!el) return () => {};
    let opened = false;
    // Capture phase: this must run before MapLibre's own toggle, whose class change the observer sees at once.
    const onButton = (e: Event) => { if ((e.target as Element).closest('.maplibregl-ctrl-attrib-button')) opened = true; };
    el.addEventListener('click', onButton, true);
    const watch = new MutationObserver(() => { if (!opened) collapseAttribution(el); });
    watch.observe(el, {attributes: true, attributeFilter: ['class']});
    collapseAttribution(el);
    const unuse = onMapUse(() => { opened = false; collapseAttribution(el); });
    return () => { el.removeEventListener('click', onButton, true); watch.disconnect(); unuse(); };
}

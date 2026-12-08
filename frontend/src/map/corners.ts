// The map's bottom corner controls hold the attribution, which the OSM licence says must stay visible.
// While the follow bar covers the bottom of the map, lift them above it.
const CORNERS = ['.maplibregl-ctrl-bottom-right', '.maplibregl-ctrl-bottom-left'];

export interface Container { querySelector(sel: string): Element | null }

/** Lift the bottom corner controls by px (0 puts them back). Safe on a removed map. */
export function liftCorners(getContainer: () => Container, px: number): void {
    try {
        const box = getContainer();
        for (const sel of CORNERS) {
            const el = box.querySelector(sel) as HTMLElement | null;
            if (el) el.style.bottom = px > 0 ? `${px}px` : '';
        }
    } catch { /* removed map */ }
}

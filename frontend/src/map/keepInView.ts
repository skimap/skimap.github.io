import type {LatLon} from '../route/graph'

/** An open card inside the map's container, in px from its left and top edges. */
export interface SheetBox { left: number; top: number; width: number }

/** Free room around the tapped place, so that the slope it lies on shows too. */
export const KEEP_MARGIN = 72;
const SLIDE_MS = 250;
/** A second tap this soon zooms the map; sliding before it would make the map forget the first one. */
export const DOUBLE_TAP_MS = 300;

/** How far the map must slide (as for panBy) to bring the point `p` clear of the card, or null when it is.
 *  A card as wide as the screen leaves the band above it; a narrower one the room beside it. */
export function panFor(p: {x: number; y: number}, view: {w: number; h: number}, sheet: SheetBox, topInset: number): [number, number] | null {
    if (sheet.width >= view.w) {
        const first = topInset + KEEP_MARGIN, last = sheet.top - KEEP_MARGIN;
        // No free band (a small phone held sideways): the middle of what is left, once.
        const y = first > last ? (topInset + sheet.top) / 2 : Math.min(Math.max(p.y, first), last);
        return Math.abs(p.y - y) < 1 ? null : [0, p.y - y];
    }
    const x = sheet.left - KEEP_MARGIN;
    return p.y > sheet.top - KEEP_MARGIN && p.x - x >= 1 ? [p.x - x, 0] : null;
}

type MoveEvent = {originalEvent?: unknown; keepInView?: boolean};
/** The part of the map the keeper uses. */
export interface KeepMap {
    on(ev: string, fn: (e: MoveEvent) => void): unknown;
    off(ev: string, fn: (e: MoveEvent) => void): unknown;
    project(lngLat: [number, number]): {x: number; y: number};
    getContainer(): {clientWidth: number; clientHeight: number};
    isMoving(): boolean;
    getCenter(): {lng: number; lat: number};
    panBy(offset: [number, number], options: {duration: number}, tag: object): unknown;
}

const GESTURES = ['dragstart', 'zoomstart', 'rotatestart'];

/** Keeps a tapped place clear of its card while the card opens and changes its size. It stops for good once the
 *  map is moved by the person or flown elsewhere by the app; only a new tap starts it again. */
export function createKeeper(map: KeepMap) {
    let last: LatLon | null = null;
    let armed = false;
    let centre = map.getCenter(); // where the tap, or the slide after it, left the map
    let waiting: ReturnType<typeof setTimeout> | null = null;
    let slide = () => {};
    const stopWaiting = () => { if (waiting !== null) { clearTimeout(waiting); waiting = null; } };
    const seen = new WeakSet<LatLon>();
    const onGesture = (e: MoveEvent) => { if (e.originalEvent) armed = false; };
    // A map that only changed its size also fires movestart, but is not moving and keeps its centre; a jump does not.
    const onMove = (e: MoveEvent) => {
        if (e.keepInView) return;
        const c = map.getCenter();
        if (map.isMoving() || Math.abs(c.lng - centre.lng) > 1e-7 || Math.abs(c.lat - centre.lat) > 1e-7) armed = false;
    };
    const onEnd = (e: MoveEvent) => { if (e.keepInView) centre = map.getCenter(); };
    const onTouch = () => { if (waiting !== null) armed = false; };
    for (const ev of GESTURES) map.on(ev, onGesture);
    map.on('movestart', onMove);
    map.on('moveend', onEnd);
    map.on('touchstart', onTouch);
    return {
        /** `at`: the tapped place of the card on top; the same array for the same tap. */
        update(at: LatLon | null, box: SheetBox | null, o: {topInset: number; off: boolean}) {
            if (at !== last) {
                armed = at !== null && !seen.has(at);
                centre = map.getCenter();
                stopWaiting();
                if (armed) waiting = setTimeout(() => { waiting = null; slide(); }, DOUBLE_TAP_MS);
            }
            last = at;
            if (at) seen.add(at);
            if (o.off) armed = false;
            slide = () => {
                if (!armed || !at || !box) return;
                const el = map.getContainer();
                const offset = panFor(map.project([at[1], at[0]]), {w: el.clientWidth, h: el.clientHeight}, box, o.topInset);
                if (offset) map.panBy(offset, {duration: SLIDE_MS}, {keepInView: true});
            };
            if (waiting === null) slide();
        },
        stop() {
            for (const ev of GESTURES) map.off(ev, onGesture);
            map.off('movestart', onMove);
            map.off('moveend', onEnd);
            map.off('touchstart', onTouch);
            stopWaiting();
        },
    };
}

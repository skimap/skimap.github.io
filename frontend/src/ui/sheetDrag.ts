// When a bottom sheet starts to follow the finger, and where it goes on release.

/** A finger that rolls this little is a tap. Safari on the iPhone reports every such move to the page and gives no
 *  click, and a field no focus, once the page cancels one. Below the 10 px or so where the phone scrolls by itself. */
const SLOP_PX = 8;

/** Whether a touch that moved this far is a drag of the sheet (dy < 0 is up). */
export const dragBegins = (dy: number): boolean => Math.abs(dy) >= SLOP_PX;

/** Where the finger was when the drag began: a busy phone tells of the first move late, when it is already far. */
export const dragFrom = (y0: number, y: number): number => y0 + Math.sign(y - y0) * SLOP_PX;

/** A touch in a field belongs to the field: moving the finger there moves the cursor. */
export function inField(target: EventTarget | null): boolean {
    const el = target as {closest?: (s: string) => unknown} | null;
    return !!el && typeof el.closest === 'function' && !!el.closest('input, select, textarea');
}

/** small: one line and its button, for sheets that have it. */
export type Detent = 'small' | 'medium' | 'large';

/** Seconds of the finger's speed that a released sheet is thrown on by. */
const THROW_S = .171;
/** From this speed on (px/s) a release is a flick, and always goes one size on. */
const FLICK_PX_PER_S = 350;
/** A sheet let go with less than this much of its smallest size showing closes. */
const KEEP = .6;

/** Which size a released sheet goes to.
 * @param stops    how much of the sheet shows at each size, in px, rising; 0 is closed
 * @param visible  how much shows now
 * @param v        the finger's speed, px/s, positive downwards */
export function landing(stops: number[], visible: number, v: number): number {
    const goal = visible - v * THROW_S;
    const ahead = stops.map((_, i) => i).filter(i => Math.abs(v) <= FLICK_PX_PER_S || (v > 0 ? stops[i] < visible : stops[i] > visible));
    if (!ahead.length) return v > 0 ? 0 : stops.length - 1;
    const best = ahead.reduce((best, i) => Math.abs(stops[i] - goal) < Math.abs(stops[best] - goal) ? i : best);
    return best === 1 && goal < stops[1] * KEEP && ahead.includes(0) ? 0 : best;
}

/** How far a sheet gives when it is pulled `px` past its largest size: less and less. */
export const stretch = (px: number): number => px * .4 / (1 + px * .4 / 90);

/** The finger's speed at release, from its last moves (px/s, positive downwards). A finger that rested first throws nothing. */
export function speedometer() {
    let moves: {y: number; t: number}[] = [];
    return {
        // The last move always stays: on a busy phone they come further apart than this.
        add(y: number, t: number) { moves = [...moves.filter((m, i) => t - m.t <= 80 || i === moves.length - 1), {y, t}]; },
        at(t: number): number {
            const first = moves[0], last = moves[moves.length - 1];
            if (!last || t - last.t > Math.max(90, 1.5 * (last.t - first.t) / (moves.length - 1)) || last.t <= first.t) return 0;
            return Math.max(-4000, Math.min(4000, (last.y - first.y) / (last.t - first.t) * 1000));
        },
    };
}

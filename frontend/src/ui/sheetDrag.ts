// When a bottom sheet starts to follow the finger, and when a pulled-down one closes on release.

/** A finger that rolls this little is a tap. Safari on the iPhone reports every such move to the page and gives no
 *  click, and a field no focus, once the page cancels one. Below the 10 px or so where the phone scrolls by itself. */
const SLOP_PX = 8;

/** Whether a touch that moved this far is a drag of the sheet (dy < 0 is up). */
export const dragBegins = (dy: number): boolean => Math.abs(dy) >= SLOP_PX;

/** A touch in a field belongs to the field: moving the finger there moves the cursor. */
export function inField(target: EventTarget | null): boolean {
    const el = target as {closest?: (s: string) => unknown} | null;
    return !!el && typeof el.closest === 'function' && !!el.closest('input, select, textarea');
}

/** A pull of a quarter of the sheet's height closes it (at most 120 px, so tall sheets need no
 *  long reach), and so does a quick downward flick. */
export const FLICK_PX_PER_MS = 0.5;
const FLICK_MIN_PX = 20;
const MAX_PULL_PX = 120;

/**
 * @param dy        how far the finger moved down since the drag began, in px
 * @param height    the sheet's height, in px
 * @param velocity  the finger's speed at release, px/ms, positive downwards
 */
export function releaseCloses(dy: number, height: number, velocity: number): boolean {
    if (dy <= 0) return false;
    if (velocity >= FLICK_PX_PER_MS && dy >= FLICK_MIN_PX) return true;
    return dy >= Math.min(MAX_PULL_PX, height / 4);
}

/** A detent change needs 15% of the height, but never more than this, so tall sheets need no long reach. */
const MAX_DETENT_PULL_PX = 100;

/** small: one line and its button, for sheets that have it. */
export type Detent = 'small' | 'medium' | 'large';

/** Where a resizable sheet settles after a drag. dy < 0 is up; velocity is px/ms, negative upwards.
 *  The lowest size closes on a downward release `releaseCloses` accepts: medium, or small where the sheet
 *  has that size (`small`). The others only ever go one step. */
export function detentAfterDrag(detent: Detent, dy: number, height: number, velocity: number, small = false): Detent | 'close' {
    const far = Math.abs(dy) >= Math.min(height * 0.15, MAX_DETENT_PULL_PX);
    if (detent === 'medium') {
        if (dy < 0 && (far || velocity < -FLICK_PX_PER_MS)) return 'large';
        return releaseCloses(dy, height, velocity) ? (small ? 'small' : 'close') : 'medium';
    }
    if (detent === 'small') {
        if (dy < 0 && (far || velocity < -FLICK_PX_PER_MS)) return 'medium';
        return releaseCloses(dy, height, velocity) ? 'close' : 'small';
    }
    if (dy > 0 && (far || velocity > FLICK_PX_PER_MS)) return 'medium';
    return 'large';
}

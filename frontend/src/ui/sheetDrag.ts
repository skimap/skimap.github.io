// When a pulled-down bottom sheet closes on release.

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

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

/** A detent change needs 15% of the height, but never more than this, so tall sheets need no long reach. */
const MAX_DETENT_PULL_PX = 100;

export type Detent = 'medium' | 'large';

/** Where a resizable sheet settles after a drag. dy < 0 is up; velocity is px/ms, negative upwards.
 *  Medium closes on a downward release `releaseCloses` accepts; large only ever steps down to medium. */
export function detentAfterDrag(detent: Detent, dy: number, height: number, velocity: number): Detent | 'close' {
    const far = Math.abs(dy) >= Math.min(height * 0.15, MAX_DETENT_PULL_PX);
    if (detent === 'medium') {
        if (dy < 0 && (far || velocity < -FLICK_PX_PER_MS)) return 'large';
        return releaseCloses(dy, height, velocity) ? 'close' : 'medium';
    }
    if (dy > 0 && (far || velocity > FLICK_PX_PER_MS)) return 'medium';
    return 'large';
}

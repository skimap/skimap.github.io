// Helpers for the you-are-here dot: compass heading and location error messages.
import type {StringKey} from '../i18n'

export interface OrientationLike {
    /** iPhone Safari: degrees clockwise from north. */
    webkitCompassHeading?: number;
    /** Degrees counter-clockwise; relative to north only when absolute. */
    alpha: number | null;
    absolute?: boolean;
}

/** Heading in degrees clockwise from north, or null when the device cannot tell. */
export function headingFrom(e: OrientationLike): number | null {
    if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) return e.webkitCompassHeading;
    if (e.absolute && typeof e.alpha === 'number' && Number.isFinite(e.alpha)) return (360 - e.alpha) % 360;
    return null;
}

/** GeolocationPositionError.code → message. */
export function geoErrorKey(code: number): StringKey {
    if (code === 1) return 'locate.denied';
    if (code === 3) return 'locate.timeout';
    return 'locate.unavailable';
}

/** GeolocateControl's internal state (`_watchState`; not in its public types). */
export type WatchState = 'OFF' | 'WAITING_ACTIVE' | 'ACTIVE_LOCK' | 'ACTIVE_ERROR' | 'BACKGROUND' | 'BACKGROUND_ERROR';
export type LocateMode = 'off' | 'follow' | 'shown' | 'error';

/** What the locate button shows for the control's state: following, shown without following,
 *  no position yet after an error (the control keeps trying), or off. */
export function modeFor(state: WatchState | undefined): LocateMode {
    switch (state) {
        case 'WAITING_ACTIVE':
        case 'ACTIVE_LOCK':
            return 'follow';
        case 'BACKGROUND':
            return 'shown';
        case 'ACTIVE_ERROR':
        case 'BACKGROUND_ERROR':
            return 'error';
        default:
            return 'off';
    }
}

/** How many trigger() calls to make. From an error the control's trigger() turns it off,
 *  so there it takes two to start over. While following (`want`) the watch must never go off:
 *  a running watch needs no call, and from BACKGROUND (the skier panned) one call puts the camera back on the dot. */
export function triggersFor(state: WatchState | undefined, want = false): number {
    if (state === 'ACTIVE_ERROR' || state === 'BACKGROUND_ERROR') return 2;
    if (want && (state === 'ACTIVE_LOCK' || state === 'WAITING_ACTIVE')) return 0;
    return 1;
}

/** The control ended its watch while a route is followed: start it again, unless the skier refused the position. */
export function shouldRearm(state: WatchState | undefined, want: boolean, denied: boolean): boolean {
    return want && !denied && state === 'OFF';
}

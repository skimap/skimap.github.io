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

// One position source for the app: LocateControl pushes every GPS fix here, and the route follower reads it.
import type {StringKey} from '../i18n'
import type {Fix} from '../route/follow'

export interface PositionFeed {
    subscribe(fn: (fix: Fix) => void): () => void
    onError(fn: (key: StringKey) => void): () => void
}

function createFeed(): PositionFeed & { push(fix: Fix): void; fail(key: StringKey): void } {
    const fixes = new Set<(fix: Fix) => void>();
    const errors = new Set<(key: StringKey) => void>();
    return {
        subscribe(fn) {
            fixes.add(fn);
            return () => void fixes.delete(fn);
        },
        onError(fn) {
            errors.add(fn);
            return () => void errors.delete(fn);
        },
        push(fix) {
            noteFix(...fix.at);
            for (const fn of [...fixes]) {
                try { fn(fix); } catch (e) { console.error(e); } // one failing subscriber must not break the others or the dot
            }
        },
        fail(key) {
            for (const fn of [...errors]) {
                try { fn(key); } catch (e) { console.error(e); }
            }
        },
    };
}

export const positionFeed = createFeed();

/** A position this old still tells where a skier starts from. */
const RECENT_MS = 2 * 60_000;
let last: {at: [number, number]; t: number} | null = null;

/** Every part of the app that gets a position says so here. */
export function noteFix(lat: number, lon: number, now = Date.now()): void { last = {at: [lat, lon], t: now}; }
export const recentFix = (now = Date.now()): [number, number] | null => last && now - last.t < RECENT_MS ? last.at : null;

/** Where the person is. While another part follows the position, a phone at rest may send no new one for this
 *  question: then the last known place is the answer, and not "allow location". */
export function locate(): Promise<[number, number]> {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) { reject(new Error('no geolocation')); return; }
        navigator.geolocation.getCurrentPosition(
            pos => { noteFix(pos.coords.latitude, pos.coords.longitude); resolve([pos.coords.latitude, pos.coords.longitude]); },
            e => { const known = recentFix(); if (known && e.code !== e.PERMISSION_DENIED) resolve(known); else reject(e); },
            {enableHighAccuracy: true, timeout: recentFix() ? 3000 : 15000, maximumAge: 5000},
        );
    });
}

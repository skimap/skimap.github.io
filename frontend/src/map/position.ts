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

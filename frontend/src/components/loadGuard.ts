// Which load is the current one. A load that finishes (or fails) after a newer one started, or after
// the layer was switched off, must change nothing.
export interface LoadGuard {
    /** A token for a new load of `key`, or null when that key is already the current one. */
    start(key: string): number | null;
    isCurrent(token: number): boolean;
    /** The load failed: true (and the key may be retried) only if it was still the current one. */
    fail(token: number): boolean;
    /** Lets the key be loaded again while this load stays current: what it showed can be bettered. */
    release(token: number): void;
    /** Forget everything: loads in flight become stale and the next start loads afresh. */
    reset(): void;
}

export function createLoadGuard(): LoadGuard {
    let seq = 0;
    let key: string | null = null;
    return {
        start(k) {
            if (key === k) return null;
            key = k;
            return ++seq;
        },
        isCurrent: token => key !== null && token === seq,
        fail(token) {
            if (key === null || token !== seq) return false;
            key = null;
            return true;
        },
        release(token) {
            if (key !== null && token === seq) key = '';
        },
        reset() { seq++; key = null; },
    };
}

// App updates without a prompt: the service worker that is waiting takes over (and the page
// reloads) as soon as it is safe: the page is hidden, or the person has not touched the screen
// for a while and nothing is busy. Never during an area save or while a route is followed. The URL hash keeps the map view
// across the reload.
import {isSaving} from './saving'
import {isFollowing} from './following'

const IDLE_MS = 5000;
const CHECK_GAP_MS = 10 * 60_000;
const CHECK_EVERY_MS = 30 * 60_000;
const RECHECK_MS = 1000;
const DOWNLOAD_MS = 60_000;
const UPDATED_KEY = 'skimap.updated';

export function shouldApplyUpdate(s: {
    waiting: boolean; hidden: boolean; saving: boolean; following: boolean; typing: boolean; idleMs: number
}): boolean {
    // a phone locked mid-route is hidden, and a reload would drop the follow: wait until it ends
    if (!s.waiting || s.saving || s.following) return false;
    if (s.hidden) return true;
    return !s.typing && s.idleMs >= IDLE_MS;
}

/** A new check for a service worker update is worth it when the last one is 10 minutes old or more. */
export function shouldCheckForUpdate(lastCheck: number | null, now: number): boolean {
    return lastCheck === null || now - lastCheck >= CHECK_GAP_MS;
}

let pending: (() => void) | null = null;
/** Set while the button waits for a version that is still being downloaded. */
let arrived: (() => void) | null = null;
let lastTouch = Date.now();
let registered: ServiceWorkerRegistration | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

const typingNow = (): boolean => {
    const tag = typeof document === 'undefined' ? '' : document.activeElement?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
};

function reloadWithNotice(apply: () => void): () => void {
    return () => {
        try { sessionStorage.setItem(UPDATED_KEY, '1'); } catch { /* private mode */ }
        apply();
    };
}

/** Remembers the function that activates the waiting service worker and reloads, and starts
 * re-checking every second whether it is safe now. */
export function setPendingUpdate(apply: () => void): void {
    pending = reloadWithNotice(apply);
    arrived?.();
    if (timer === undefined) timer = setInterval(() => { applyPendingUpdate(); }, RECHECK_MS);
}

/** Applies the waiting update when it is safe; true when it did. */
export function applyPendingUpdate(hidden: boolean = typeof document !== 'undefined' && document.visibilityState === 'hidden'): boolean {
    if (!shouldApplyUpdate({
        waiting: pending !== null, hidden, saving: isSaving(), following: isFollowing(),
        typing: typingNow(), idleMs: Date.now() - lastTouch,
    })) return false;
    take();
    return true;
}

function take(): void {
    const apply = pending!;
    pending = null;
    clearInterval(timer);
    timer = undefined;
    apply();
}

export type UpdateResult = 'updating' | 'latest' | 'busy' | 'offline';

/** The button: looks for a new version now and changes to it without waiting for a quiet moment, except
 * during an area save or while a route is followed. Without a service worker the page loads again. */
export async function updateNow(registration: ServiceWorkerRegistration | null = registered, waitMs = DOWNLOAD_MS,
                                reload: () => void = () => window.location.reload()): Promise<UpdateResult> {
    const busy = () => isSaving() || isFollowing();
    if (busy()) return 'busy';
    if (!pending) {
        if (!registration) { reload(); return 'updating'; }
        try { await registration.update(); } catch { return 'offline'; }
        const coming = registration.installing ?? registration.waiting;
        if (!pending && !coming) return 'latest';
        if (!pending) await new Promise<void>(done => {
            const late = setTimeout(done, waitMs);
            const end = () => { clearTimeout(late); done(); };
            arrived = end;
            coming!.addEventListener('statechange', () => { if (coming!.state === 'redundant') end(); });
        });
        arrived = null;
        if (!pending) return 'offline';
        if (busy()) return 'busy';
    }
    take();
    return 'updating';
}

/** True once after an update reload: the flag set before the reload is removed here. */
export const updatedNotice: boolean = (() => {
    try {
        const was = sessionStorage.getItem(UPDATED_KEY) === '1';
        sessionStorage.removeItem(UPDATED_KEY);
        return was;
    } catch { return false; }
})();

export function applyUpdatesWhenHidden(): void {
    document.addEventListener('visibilitychange', () => { applyPendingUpdate(); });
    for (const e of ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'keydown', 'wheel']) {
        document.addEventListener(e, () => { lastTouch = Date.now(); }, {passive: true, capture: true});
    }
}

/** Looks for a new version when the page comes back (at most every 10 minutes) and every 30
 * minutes while it is visible. A failed check (offline) is silent. */
export function checkForUpdates(registration: ServiceWorkerRegistration): void {
    registered = registration;
    let last: number | null = null;
    const check = () => {
        last = Date.now();
        registration.update().catch(() => { /* offline */ });
    };
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && shouldCheckForUpdate(last, Date.now())) check();
    });
    window.setInterval(() => { if (document.visibilityState === 'visible') check(); }, CHECK_EVERY_MS);
}

// App updates without a prompt: the service worker that is waiting takes over (and the page
// reloads) as soon as it is safe: the page is hidden, or was not touched since it opened, or not for a
// while, and nothing is open that a reload would lose (openWork.ts). Never during an area save or while a route is
// followed. Until then the map offers it as a button (updateOffered). The URL hash keeps the map view across the reload.
import {isSaving} from './saving'
import {isFollowing} from './following'
import {hasOpenWork, holdsPage} from './openWork'

const IDLE_MS = 5000;
const CHECK_GAP_MS = 10 * 60_000;
const CHECK_EVERY_MS = 30 * 60_000;
const RECHECK_MS = 250;
const DOWNLOAD_MS = 60_000;
const UPDATED_KEY = 'skimap.updated';

export function shouldApplyUpdate(s: {
    waiting: boolean; hidden: boolean; saving: boolean; following: boolean; typing: boolean; openWork: boolean; untouched: boolean; idleMs: number
}): boolean {
    // a phone locked mid-route is hidden, and a reload would drop the follow: wait until it ends
    if (!s.waiting || s.saving || s.following || s.openWork) return false;
    if (s.hidden) return true;
    return !s.typing && (s.untouched || s.idleMs >= IDLE_MS);
}

/** A new check for a service worker update is worth it when the last one is 10 minutes old or more. */
export function shouldCheckForUpdate(lastCheck: number | null, now: number): boolean {
    return lastCheck === null || now - lastCheck >= CHECK_GAP_MS;
}

let pending: (() => void) | null = null;
let lastTouch = Date.now();
/** Nothing was touched since the app was opened or came back. Not known, so false, before applyUpdatesWhenHidden. */
let untouched = false;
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
 * re-checking several times a second whether it is safe now. */
export function setPendingUpdate(apply: () => void): void {
    pending = reloadWithNotice(apply);
    if (timer === undefined) timer = setInterval(() => { if (!applyPendingUpdate()) offerUpdate(); }, RECHECK_MS);
}

/** Loads the page again when it is safe, for a new map build. A waiting app version does that by itself. */
export function reloadWhenSafe(reload: () => void = () => window.location.reload()): void {
    if (!pending) setPendingUpdate(reload);
}

/** Applies the waiting update when it is safe; true when it did. */
export function applyPendingUpdate(hidden: boolean = typeof document !== 'undefined' && document.visibilityState === 'hidden'): boolean {
    if (!shouldApplyUpdate({
        waiting: pending !== null, hidden, saving: isSaving(), following: isFollowing(),
        typing: typingNow(), openWork: hasOpenWork(), untouched, idleMs: Date.now() - lastTouch,
    })) return false;
    take();
    return true;
}

function take(): void {
    const apply = pending!;
    clearPending();
    apply();
}

function clearPending(): void {
    pending = null;
    clearInterval(timer);
    timer = undefined;
    offerUpdate();
}

let offered = false;
const offerListeners = new Set<() => void>();

/** Whether a new version waits that the person can take now with a tap: not over anything a reload would lose. */
export const updateOffered = (): boolean => offered;

export function subscribeOffer(listener: () => void): () => void {
    offerListeners.add(listener);
    return () => { offerListeners.delete(listener); };
}

/** Looks again whether the waiting version can be offered. */
export function offerUpdate(): void {
    const now = pending !== null && !isSaving() && !isFollowing() && !hasOpenWork();
    if (now === offered) return;
    offered = now;
    offerListeners.forEach(f => f());
}

export type UpdateResult = 'updating' | 'latest' | 'busy' | 'offline';

/** Waits until the worker is downloaded; false when that fails or takes longer than waitMs. */
function downloaded(worker: ServiceWorker, waitMs: number): Promise<boolean> {
    return new Promise(done => {
        const late = setTimeout(() => done(false), waitMs);
        const look = () => {
            if (worker.state === 'installing' || worker.state === 'parsed') return;
            clearTimeout(late);
            done(worker.state !== 'redundant');
        };
        worker.addEventListener('statechange', look);
        look();
    });
}

/** Changes to a downloaded worker and loads the page again once it is on. */
function changeTo(worker: ServiceWorker, reload: () => void): () => void {
    return () => {
        if (worker.state === 'activated') { reload(); return; }
        worker.addEventListener('statechange', () => { if (worker.state === 'activated') reload(); });
        worker.postMessage({type: 'SKIP_WAITING'});
    };
}

let looking: Promise<UpdateResult> | null = null;

/** A second tap while the first one is still looking gets the same answer. */
export function updateNow(...args: Parameters<typeof look>): Promise<UpdateResult> {
    looking ??= look(...args).finally(() => { looking = null; });
    return looking;
}

/** The button: looks for a new version now and changes to it without waiting for a quiet moment, except
 * during an area save, while days are being sent, or while a route is followed. It talks to the new worker itself: workbox announces a
 * version found later in the page's life only once, and not again after a download that broke off. A version
 * it cannot change to now is left to the silent update. When there is no newer app, a waiting map build is loaded.
 * Without a service worker the page loads again. */
async function look(registration: ServiceWorkerRegistration | null = registered, waitMs = DOWNLOAD_MS,
                    reload: () => void = () => window.location.reload()): Promise<UpdateResult> {
    const busy = () => isSaving() || isFollowing() || holdsPage('days');
    const later = (worker: ServiceWorker) => { if (!pending) setPendingUpdate(changeTo(worker, reload)); };
    if (busy()) {
        if (registration?.waiting) later(registration.waiting);
        return 'busy';
    }
    if (!registration) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
        reload();
        return 'updating';
    }
    if (registration.active?.state === 'activating') return 'updating'; // tapped again just before the reload
    if (!registration.active) return takeMap(); // the first visit: the page came from the network just now
    if (!registration.waiting) {
        let late: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([registration.update(), new Promise((_, no) => { late = setTimeout(no, waitMs); })]);
        } catch { return 'offline'; } finally { clearTimeout(late); }
    }
    const coming = registration.installing ?? registration.waiting;
    if (!coming) return takeMap();
    if (!await downloaded(coming, waitMs)) {
        coming.addEventListener('statechange', () => { if (coming.state === 'installed') later(coming); });
        return 'offline';
    }
    if (busy()) { later(coming); return 'busy'; }
    clearPending(); // the timer must not change to it a second time
    reloadWithNotice(changeTo(coming, reload))();
    return 'updating';
}

function takeMap(): UpdateResult {
    if (!pending) return 'latest';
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
    // Right after an update the page waits for a quiet moment, so that it can never reload over and over.
    untouched = !updatedNotice;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') untouched = true;
        applyPendingUpdate();
    });
    for (const e of ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'keydown', 'wheel']) {
        document.addEventListener(e, () => {
            lastTouch = Date.now();
            if (e !== 'pointermove') untouched = false; // a mouse passing over the page is not using it
        }, {passive: true, capture: true});
    }
}

/** Looks for a new version at the opening (the browser's own look can come many seconds later), when the page
 * comes back (at most every 10 minutes) and every 30 minutes while it is visible. A failed check (offline) is silent. */
export function checkForUpdates(registration: ServiceWorkerRegistration): void {
    registered = registration;
    let last: number | null = null;
    const check = () => {
        last = Date.now();
        registration.update().catch(() => { /* offline */ });
    };
    if (registration.active) check(); // not on the first visit: the page came from the network just now
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && shouldCheckForUpdate(last, Date.now())) check();
    });
    window.setInterval(() => { if (document.visibilityState === 'visible') check(); }, CHECK_EVERY_MS);
}

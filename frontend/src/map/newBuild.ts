// A page kept open for days would go on asking for the files of a map build that is deleted by then. This looks
// for a newer build when the page comes back, now and then, and when a file of the build is gone, and hands over when
// there is one.
import {loadManifestInfo, type Manifest} from './manifest'
import {shouldCheckForUpdate, updateNow, type UpdateResult} from '../offline/update'

const CHECK_EVERY_MS = 30 * 60_000;
/** A build whose files are gone asks at most this often. */
const GONE_GAP_MS = 60_000;
const goneListeners = new Set<() => void>();
/** Looks for a newer build now; true when there is one. */
const lookers = new Set<() => Promise<boolean>>();

/** A file of the build on the screen answered "not there". */
export const buildGone = (): void => goneListeners.forEach(f => f());

/** Whether `now` is another map than the one on the screen. The kept manifest (no network) says nothing new. */
export function isNewBuild(shown: Manifest, now: {manifest: Manifest; fromKept: boolean}): boolean {
    return !now.fromKept && now.manifest.version !== shown.version;
}

/** Calls `onNew` once when a newer build is live. Returns the stop function. */
export function watchBuild(shown: Manifest, onNew: () => void, load: () => ReturnType<typeof loadManifestInfo> = loadManifestInfo): () => void {
    let last = Date.now(), done = false;
    let lastGone = -Infinity;
    const check = () => {
        if (done || document.visibilityState !== 'visible' || !shouldCheckForUpdate(last, Date.now())) return;
        void look();
    };
    const onGone = () => {
        if (done || Date.now() - lastGone < GONE_GAP_MS) return;
        lastGone = Date.now();
        void look();
    };
    const look = async (): Promise<boolean> => {
        last = Date.now();
        try {
            const m = await load();
            if (done || !isNewBuild(shown, m)) return false;
        } catch { return false; /* no network */ }
        stop();
        onNew();
        return true;
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const stop = () => { done = true; goneListeners.delete(onGone); lookers.delete(look); window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
    document.addEventListener('visibilitychange', check);
    goneListeners.add(onGone);
    lookers.add(look);
    return stop;
}

/** The button: a newer app, and when there is none, a newer map. */
export async function updateAppAndMap(update: () => Promise<UpdateResult> = updateNow): Promise<UpdateResult> {
    const app = await update();
    if (app !== 'latest') return app;
    const found = await Promise.all([...lookers].map(look => look()));
    return found.includes(true) ? update() : app;
}

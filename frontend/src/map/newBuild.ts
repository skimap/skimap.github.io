// A page kept open for days would go on asking for the files of a map build that is deleted by then. This looks
// for a newer build when the page comes back, and now and then, and hands over when there is one.
import {loadManifestInfo, type Manifest} from './manifest'
import {shouldCheckForUpdate} from '../offline/update'

const CHECK_EVERY_MS = 30 * 60_000;

/** Whether `now` is another map than the one on the screen. The kept manifest (no network) says nothing new. */
export function isNewBuild(shown: Manifest, now: {manifest: Manifest; fromKept: boolean}): boolean {
    return !now.fromKept && now.manifest.version !== shown.version;
}

/** Calls `onNew` once when a newer build is live. Returns the stop function. */
export function watchBuild(shown: Manifest, onNew: () => void, load: () => ReturnType<typeof loadManifestInfo> = loadManifestInfo): () => void {
    let last = Date.now(), done = false;
    const check = () => {
        if (done || document.visibilityState !== 'visible' || !shouldCheckForUpdate(last, Date.now())) return;
        last = Date.now();
        load().then(m => { if (!done && isNewBuild(shown, m)) { stop(); onNew(); } }).catch(() => { /* no network */ });
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const stop = () => { done = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
    document.addEventListener('visibilitychange', check);
    return stop;
}

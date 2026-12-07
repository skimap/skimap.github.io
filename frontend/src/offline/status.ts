// Whether the app is offline: the browser says so, or a network request failed and none has
// succeeded since.
let failed = false;
const listeners = new Set<(offline: boolean) => void>();
let attached = false;

export function isOffline(): boolean {
    return (typeof navigator !== 'undefined' && navigator.onLine === false) || failed;
}

function notify() {
    const v = isOffline();
    for (const fn of [...listeners]) fn(v);
}

function set(value: boolean) {
    if (failed === value) return;
    failed = value;
    notify();
}

export const reportNetworkFailure = () => set(true);
export const reportNetworkSuccess = () => set(false);

export function subscribeOffline(fn: (offline: boolean) => void): () => void {
    listeners.add(fn);
    if (!attached && typeof window !== 'undefined') {
        attached = true;
        window.addEventListener('online', () => { failed = false; notify(); });
        window.addEventListener('offline', notify);
    }
    return () => { listeners.delete(fn); };
}

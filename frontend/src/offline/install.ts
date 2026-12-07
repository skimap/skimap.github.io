// Getting the app onto the home screen, so the browser keeps saved maps.

/** Safari on an iPhone or iPad: the only iOS browser that can add to the Home Screen. */
export function isIosSafari(ua: string): boolean {
    return /iPhone|iPad|iPod/.test(ua) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\//.test(ua);
}

export function isStandalone(): boolean {
    return window.matchMedia?.('(display-mode: standalone)').matches
        || (navigator as Navigator & {standalone?: boolean}).standalone === true;
}

interface InstallPromptEvent extends Event {
    prompt(): Promise<void>;
}

let deferred: InstallPromptEvent | null = null;

/** Keeps the browser's install offer for a button; call once at start-up. */
export function captureInstallPrompt(): void {
    window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferred = e as InstallPromptEvent;
    });
    window.addEventListener('appinstalled', () => { deferred = null; });
}

/** Shows the browser's install dialog; null when none was offered. */
export function installPrompt(): (() => Promise<void>) | null {
    const e = deferred;
    if (!e) return null;
    return async () => {
        deferred = null;
        await e.prompt();
    };
}

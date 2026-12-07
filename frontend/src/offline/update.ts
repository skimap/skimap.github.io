// App updates without a prompt: the service worker that is waiting takes over (and the page
// reloads) when the person has left the app, never while an area save runs. The URL hash keeps
// the map view across the reload.
import {isSaving} from './saving'

export function shouldApplyUpdate(s: {waiting: boolean; hidden: boolean; saving: boolean}): boolean {
    return s.waiting && s.hidden && !s.saving;
}

let pending: (() => void) | null = null;

/** Remembers the function that activates the waiting service worker and reloads. */
export function setPendingUpdate(apply: () => void): void {
    pending = apply;
}

/** Applies the waiting update when the page is hidden and no save runs; true when it did. */
export function applyPendingUpdate(hidden: boolean = document.visibilityState === 'hidden'): boolean {
    if (!shouldApplyUpdate({waiting: pending !== null, hidden, saving: isSaving()})) return false;
    const apply = pending!;
    pending = null;
    apply();
    return true;
}

export function applyUpdatesWhenHidden(): void {
    document.addEventListener('visibilitychange', () => { applyPendingUpdate(); });
}

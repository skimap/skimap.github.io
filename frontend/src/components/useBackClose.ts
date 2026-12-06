import {useEffect, useRef} from 'react'

// The phone's back button closes an open sheet instead of leaving the map. Opening a sheet pushes
// one history entry with the same URL (so the map's #zoom/lat/lon address is unchanged); back pops
// it and closes the sheet; closing from the screen pops it ourselves, but only while it is still the
// top entry. The map keeps the address fresh with replaceState, which must keep history.state.

interface Win {
    addEventListener(type: 'popstate', listener: () => void): void;
    removeEventListener(type: 'popstate', listener: () => void): void;
    history: { pushState(state: unknown, title: string, url: string): void; back(): void; readonly state: unknown };
    location: { readonly href: string };
}

/** Returns `attach(onClose)`, which opens a sheet's entry and returns the function that detaches it. */
export function createBackCloser(win: Win) {
    let owner: { entry: number; token: number; onClose: () => void } | null = null;
    let seq = 0;
    const onPop = () => {
        const o = owner;
        if (!o) return;
        owner = null;
        win.removeEventListener('popstate', onPop);
        o.onClose();
    };
    return (onClose: () => void): (() => void) => {
        const token = ++seq;
        if (owner) {
            // Another sheet is being replaced in the same turn: it keeps the entry, we take it over.
            owner = {...owner, token, onClose};
        } else {
            win.history.pushState({sheet: token}, '', win.location.href);
            owner = {entry: token, token, onClose};
            win.addEventListener('popstate', onPop);
        }
        return () => {
            // Later than any sheet that opens in the same commit, which takes the entry over first.
            queueMicrotask(() => {
                if (owner?.token !== token) return;
                const entry = owner.entry;
                owner = null;
                win.removeEventListener('popstate', onPop);
                if ((win.history.state as { sheet?: number } | null)?.sheet === entry) win.history.back();
            });
        };
    };
}

let shared: ReturnType<typeof createBackCloser> | null = null;

/** While `open`, the back button calls `onClose`. */
export function useBackClose(open: boolean, onClose: () => void): void {
    const latest = useRef(onClose);
    latest.current = onClose;
    useEffect(() => {
        if (!open) return;
        shared ??= createBackCloser(window);
        return shared(() => latest.current());
    }, [open]);
}

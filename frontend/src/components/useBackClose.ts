import {useEffect, useRef, useState} from 'react'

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

let lastPop: { at: number; href: string } | null = null;

/** A sheet's history entry was popped just before `href` became the address. The browser then fires
 * hashchange for the older hash stored in the entry below it; the map's hash sync must ignore that
 * and keep the map where it is. A link pasted later, or to another address, is not a pop. */
export function sheetPopRecently(href: string, ms = 1000): boolean {
    const hit = lastPop !== null && lastPop.href === href && Date.now() - lastPop.at < ms;
    if (hit) lastPop = null; // one pop, one hashchange
    return hit;
}

/** Returns `attach(onClose)`, which opens a sheet's entry and returns the function that detaches it. */
export function createBackCloser(win: Win) {
    let owner: { entry: number; token: number; onClose: () => void } | null = null;
    let seq = 0;
    const onPop = () => {
        const o = owner;
        if (!o) return;
        owner = null;
        lastPop = {at: Date.now(), href: win.location.href};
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
                if ((win.history.state as { sheet?: number } | null)?.sheet === entry) {
                    // the pop is stamped when it lands, so a link pasted soon after is not mistaken for it
                    const landed = () => { lastPop = {at: Date.now(), href: win.location.href}; win.removeEventListener('popstate', landed); };
                    win.addEventListener('popstate', landed);
                    win.history.back();
                }
            });
        };
    };
}

let shared: ReturnType<typeof createBackCloser> | null = null;

/** While `open`, the back button calls `onClose`. A handler that returns 'stay' keeps the sheet open
 * and gets a fresh history entry, so the next back reaches it again. */
export function useBackClose(open: boolean, onClose: () => void | 'stay'): void {
    const latest = useRef(onClose);
    latest.current = onClose;
    const [arm, setArm] = useState(0);
    useEffect(() => {
        if (!open) return;
        shared ??= createBackCloser(window);
        return shared(() => { if (latest.current() === 'stay') setArm(a => a + 1); });
    }, [open, arm]);
}

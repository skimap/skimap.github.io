import {RefObject, useEffect, useRef} from 'react'
import {restoreTarget} from './sheetFocus'

/** While open: focus moves into the window (to `initial`, else the window itself) and returns to
 * the opener on close; Esc closes. `trap` also keeps Tab inside the window. */
export function useWindowFocus(open: boolean, win: RefObject<HTMLElement>, onClose: () => void, trap = false, initial?: RefObject<HTMLElement>) {
    // The latest onClose, so an inline callback does not re-run the effect (and re-steal focus) on every render.
    const close = useRef(onClose);
    close.current = onClose;
    useEffect(() => {
        if (!open) return;
        const leave = windows.push(() => close.current());
        const a = document.activeElement;
        const opener = a && a !== document.body && typeof (a as HTMLElement).focus === 'function' ? a as HTMLElement : null;
        const el = win.current;
        (initial?.current ?? el)?.focus({preventScroll: true});
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { if (escapeCloses(e)) windows.escape(); return; }
            if (e.key !== 'Tab' || !trap || !el) return;
            const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(n => !n.hasAttribute('disabled'));
            const next = trapTarget(items.indexOf(document.activeElement as HTMLElement), items.length, e.shiftKey);
            if (next !== null) { e.preventDefault(); items[next].focus(); }
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            leave();
            restoreTarget(opener, document.activeElement, document.body, el)?.focus({preventScroll: true});
        };
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Esc closes the window, unless something inside it (a menu) already took the key. */
export function escapeCloses(e: {key: string; defaultPrevented: boolean}): boolean {
    return e.key === 'Escape' && !e.defaultPrevented;
}

export const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Where Tab or Shift+Tab sends focus to keep it in a window of `count` focusable items, given the
 * index now focused (-1: outside the items). null: let the browser move it. */
export function trapTarget(index: number, count: number, back: boolean): number | null {
    if (count === 0) return null;
    if (index < 0) return back ? count - 1 : 0;
    if (!back && index === count - 1) return 0;
    if (back && index === 0) return count - 1;
    return null;
}

/** The open windows, oldest first. Esc closes only the top one. */
export function createWindowStack() {
    const stack: Array<() => void> = [];
    return {
        /** Register an open window; returns the function that removes it. */
        push(close: () => void): () => void {
            stack.push(close);
            return () => { const i = stack.indexOf(close); if (i >= 0) stack.splice(i, 1); };
        },
        /** Esc: close the top window only. */
        escape(): void { stack[stack.length - 1]?.(); },
        size: () => stack.length,
    };
}

const windows = createWindowStack();

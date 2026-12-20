import {RefObject, useEffect} from 'react'
import {restoreTarget} from './sheetFocus'

/** While open: focus moves into the window (to `initial`, else the window itself) and returns to
 * the opener on close; Esc closes. `trap` also keeps Tab inside the window. */
export function useWindowFocus(open: boolean, win: RefObject<HTMLElement>, onClose: () => void, trap = false, initial?: RefObject<HTMLElement>) {
    useEffect(() => {
        if (!open) return;
        const a = document.activeElement;
        const opener = a && a !== document.body && typeof (a as HTMLElement).focus === 'function' ? a as HTMLElement : null;
        const el = win.current;
        (initial?.current ?? el)?.focus({preventScroll: true});
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { onClose(); return; }
            if (e.key !== 'Tab' || !trap || !el) return;
            const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(n => !n.hasAttribute('disabled'));
            const next = trapTarget(items.indexOf(document.activeElement as HTMLElement), items.length, e.shiftKey);
            if (next !== null) { e.preventDefault(); items[next].focus(); }
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            restoreTarget(opener, document.activeElement, document.body, el)?.focus({preventScroll: true});
        };
    }, [open, onClose]); // eslint-disable-line react-hooks/exhaustive-deps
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

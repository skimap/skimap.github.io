// Two rules for the keyboard and for screen readers while a sheet is open.

/** When the button that was pressed disappears, focus would fall back to the page. It goes on to what took the
 *  button's place instead: an element marked data-focus, else `fallback` (the heading). Returns how to stop. */
export function keepFocusIn(sheet: HTMLElement, fallback: () => HTMLElement | null): () => void {
    let last: Element | null = null;
    const doc = sheet.ownerDocument;
    const onIn = (e: FocusEvent) => { last = e.target as Element; };
    // Focus that left something still on the page was moved by the person.
    const onOut = (e: FocusEvent) => { if ((e.target as Element).isConnected && !(e.target as HTMLButtonElement).disabled) last = null; };
    const watch = new MutationObserver(() => {
        if (!last || last.isConnected || (doc.activeElement !== null && doc.activeElement !== doc.body)) return;
        last = null;
        (sheet.querySelector<HTMLElement>('[data-focus]') ?? fallback())?.focus({preventScroll: false});
    });
    sheet.addEventListener('focusin', onIn);
    sheet.addEventListener('focusout', onOut);
    watch.observe(sheet, {childList: true, subtree: true});
    return () => { watch.disconnect(); sheet.removeEventListener('focusin', onIn); sheet.removeEventListener('focusout', onOut); };
}

/** Everything beside `sheet` can be neither focused nor read while it covers the screen; what is marked data-live
 *  (spoken messages) stays. Returns how to undo it. */
export function inertBehind(sheet: HTMLElement): () => void {
    const done: Element[] = [];
    for (let el: HTMLElement | null = sheet; el && el !== el.ownerDocument.body; el = el.parentElement) {
        for (const other of Array.from(el.parentElement?.children ?? [])) {
            if (other === el || other.hasAttribute('inert') || other.hasAttribute('data-live')) continue;
            other.setAttribute('inert', '');
            done.push(other);
        }
    }
    return () => done.forEach(el => el.removeAttribute('inert'));
}

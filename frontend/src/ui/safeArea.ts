/** Extra top padding for a base value: the status-bar inset the installed app draws under. */
export function padTop(base: number, inset: number): number {
    return base + (Number.isFinite(inset) && inset > 0 ? inset : 0);
}

/** The current env(safe-area-inset-top) in px (0 in a normal browser tab). */
export function safeAreaTop(doc: Document = document): number {
    const probe = doc.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;top:env(safe-area-inset-top);height:0';
    doc.body.append(probe);
    const inset = probe.getBoundingClientRect().top;
    probe.remove();
    return inset;
}

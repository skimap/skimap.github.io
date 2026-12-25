/** What the message line at the top and the open map key on the left take from the map right now, in px from the edges.
 *  Read when the map is fitted to something, so that its ends do not land behind them. */
export function covered(doc: Document = document): {top: number; left: number} {
    const box = (id: string) => doc.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect()
    const line = box('status-line'), key = box('legend')
    return {
        top: line && line.height > 0 ? Math.ceil(line.bottom) : 0,
        left: key && key.height > 120 ? Math.ceil(key.right) : 0, // closed it is one low button
    }
}

/** `pad` with room for what `covered` found. The map keeps at least 160 px in both directions. */
export function clearOf(pad: {top: number; left: number; right: number; bottom: number}, over: {top: number; left: number}, width: number, height: number) {
    const top = over.top > 0 ? Math.min(Math.max(pad.top, over.top + 24), Math.max(pad.top, height - pad.bottom - 160)) : pad.top
    const left = over.left > 0 && width - over.left - pad.right >= 300 ? Math.max(pad.left, over.left + 24) : pad.left
    return {...pad, top, left}
}

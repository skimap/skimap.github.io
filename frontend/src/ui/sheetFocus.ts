export interface FocusNode { isConnected: boolean; focus(o?: {preventScroll?: boolean}): void }

/** Where focus goes when a sheet closes: back to what opened it, unless that is gone or the person
 * has already moved focus somewhere outside the sheet. */
export function restoreTarget(
    opener: FocusNode | null,
    active: {contains?: unknown} | null,
    body: unknown,
    sheet: {contains(n: unknown): boolean} | null,
): FocusNode | null {
    if (!opener || !opener.isConnected) return null;
    if (active === null || active === body) return opener;
    return sheet && sheet.contains(active) ? opener : null;
}

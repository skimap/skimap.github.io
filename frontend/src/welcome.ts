// Whether this is a device's first opening, which starts the tour (tour.ts). Ended or skipped, it never starts by itself again.

export const WELCOMED_KEY = 'skimap.welcomed'

/** The parts of an address that open something (route/share, live/invite, day/dayLink, resort/resorts, the owner's review link).
 *  Anything else, like Facebook's fbclid, is another site's mark on the plain address. */
const OPENS = ['pin', 'from', 'to', 'group', 'day', 'days', 'add', 'review', 'terep'];

/** Only for somebody new who came to the plain address: a link already says what it opens. */
export const shouldWelcome = (seen: string | null, url: {search: string; hash: string}): boolean =>
  seen === null && url.hash === '' && !OPENS.some(k => new URLSearchParams(url.search).has(k))

/** What this browser remembers of the greeting; null also when the storage is blocked. */
export function seenWelcome(): string | null {
  try { return localStorage.getItem(WELCOMED_KEY) } catch { return null }
}

export function markWelcomed(): void {
  try { localStorage.setItem(WELCOMED_KEY, '1') } catch { /* private mode: it stays away for this visit */ }
}

// Which bottom sheet is on top, and whether a planned route is still
// underneath it. The route is kept beneath other sheets so it can be
// revealed again when they close. A sheet opened from another remembers it
// (`previous`), so close and Back return there.
//
// While following, the route stays put under everything (pins included)
// and collapses to a one-line bar. Back closes whatever covers the bar
// first, then stops following.

export type SheetId =
  | 'route'
  | 'segment'
  | 'estimate'
  | 'sun'
  | 'descent'
  | 'pin'
  | 'offline'
  | 'group'
  | 'join'
  | 'info'
  | 'link'
  | 'meetSet'
  | 'more'
  | 'layers'
  | 'day'
  | 'signIn'
  | 'report'
  | 'reports'
  | 'account'

export interface Sheets {
  top: SheetId | null
  // The sheet that `top` was opened from, so close and Back return to it.
  previous: SheetId | null
  route: boolean
  follow: boolean
}

export type BackTarget = 'close-top' | 'stop-follow' | 'none'

export const NO_SHEETS: Readonly<Sheets> = Object.freeze({ top: null, previous: null, route: false, follow: false })

export function openSheet(s: Sheets, id: SheetId): Sheets {
  if (id === s.top) return s
  return { top: id, previous: s.top, route: id === 'route' ? true : s.route, follow: s.follow }
}

export function closeSheet(s: Sheets, id: SheetId): Sheets {
  if (id === 'route') {
    // Following: the route collapses to the bar rather than ending.
    if (s.follow) return { top: null, previous: null, route: true, follow: true }
    // Closing the route ends it, wherever it sits.
    if (s.top === 'route') return { top: s.previous, previous: null, route: false, follow: false }
    return { top: s.top, previous: s.previous === 'route' ? null : s.previous, route: false, follow: false }
  }
  if (s.top === id) {
    return { top: s.previous ?? (s.route && !s.follow ? 'route' : null), previous: null, route: s.route, follow: s.follow }
  }
  if (s.previous === id) return { ...s, previous: null }
  return s
}

// Swap the sheet on top in place, keeping what it covers.
export function replaceTop(s: Sheets, id: SheetId): Sheets {
  return { ...s, top: id }
}

export function held(s: Sheets, id: SheetId): boolean {
  return s.top === id || s.previous === id
}

// Drop sheets that can no longer be shown (the account sheet after sign-out).
export function dropUnavailable(s: Sheets, available: (id: SheetId) => boolean): Sheets {
  let { top, previous } = s
  while (top !== null && !available(top)) {
    top = previous
    previous = null
  }
  if (previous !== null && !available(previous)) previous = null
  if (top === s.top && previous === s.previous) return s
  return { ...s, top, previous }
}

export function startFollowing(s: Sheets): Sheets {
  if (!s.route) return s
  return { top: null, previous: null, route: true, follow: true }
}

export function stopFollowing(s: Sheets): Sheets {
  return { top: s.top ?? (s.route ? 'route' : null), previous: s.previous, route: s.route, follow: false }
}

// Back closes the top sheet first; with nothing on top while following,
// back stops following.
export function backTarget(s: Sheets): BackTarget {
  if (s.follow) return s.top === null ? 'stop-follow' : 'close-top'
  if (s.top !== null && s.top !== 'route') return 'close-top'
  return 'none'
}

export function isOpen(s: Sheets, id: SheetId): boolean {
  return s.top === id
}

export function routeCovered(s: Sheets): boolean {
  return s.route && s.top !== 'route'
}

// Which bottom sheet is on top, and whether a planned route is still
// underneath it. The route is kept beneath other sheets so it can be
// revealed again when they close; only dropping a pin ends it.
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
  route: boolean
  follow: boolean
}

export type BackTarget = 'close-top' | 'stop-follow' | 'none'

export const NO_SHEETS: Readonly<Sheets> = Object.freeze({ top: null, route: false, follow: false })

export function openSheet(s: Sheets, id: SheetId): Sheets {
  if (id === 'route') return { top: 'route', route: true, follow: s.follow }
  // Dropping a pin ends the route, unless the route is being followed.
  if (id === 'pin') return { top: 'pin', route: s.follow, follow: s.follow }
  return { top: id, route: s.route, follow: s.follow }
}

export function closeSheet(s: Sheets, id: SheetId): Sheets {
  if (id === 'route') {
    // Following: the route collapses to the bar rather than ending.
    if (s.follow) return { top: null, route: true, follow: true }
    // Closing the route ends it, wherever it sits; a sheet on top stays on top.
    return { top: s.top === 'route' ? null : s.top, route: false, follow: false }
  }
  if (s.top !== id) return s
  // Following: sheets open over the bar, so closing one shows the bar.
  if (s.follow) return { top: null, route: true, follow: true }
  return { top: s.route ? 'route' : null, route: s.route, follow: s.follow }
}

export function startFollowing(s: Sheets): Sheets {
  if (!s.route) return s
  return { top: null, route: true, follow: true }
}

export function stopFollowing(s: Sheets): Sheets {
  return { top: s.top ?? (s.route ? 'route' : null), route: s.route, follow: false }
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

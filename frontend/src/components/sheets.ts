// Which bottom sheet is on top, and whether a planned route is still
// kept. Closing the route sheet minimises the route to a bar; a sheet
// opened over the route returns to it through `previous`. A sheet opened from another remembers it
// (`previous`), so close and Back return there.
//
// While following, the route stays put under everything (pins included)
// and collapses to a one-line bar. Back closes whatever covers the bar
// first, then stops following.

export type SheetId =
  | 'route'
  | 'segment'
  | 'estimate'
  | 'hut'
  | 'lift'
  | 'sun'
  | 'descent'
  | 'pin'
  | 'offline'
  | 'group'
  | 'join'
  | 'info'
  | 'link'
  | 'contact'
  | 'meetSet'
  | 'split'
  | 'splitPick'
  | 'more'
  | 'layers'
  | 'day'
  | 'signIn'
  | 'report'
  | 'reports'
  | 'account'
  | 'resort'
  | 'embed'
  | 'areas'
  | 'shownDay'
  | 'home'

export interface Sheets {
  top: SheetId | null
  // The sheet that `top` was opened from, so close and Back return to it.
  previous: SheetId | null
  route: boolean
  follow: boolean
}

export type BackTarget = 'close-top' | 'stop-follow' | 'none'

export const NO_SHEETS: Readonly<Sheets> = Object.freeze({ top: null, previous: null, route: false, follow: false })

// `wideNarrow`: a laptop under 1100 px, where the friends panel cannot sit beside the route panel. It
// minimises the route and closing it does not bring the route back (the bar's Open does).
export function openSheet(s: Sheets, id: SheetId, opts: { wideNarrow?: boolean } = {}): Sheets {
  if (id === s.top) return s
  if (opts.wideNarrow && id === 'group' && s.top === 'route') return { top: 'group', previous: null, route: true, follow: s.follow }
  return { top: id, previous: s.top, route: id === 'route' ? true : s.route, follow: s.follow }
}

export function closeSheet(s: Sheets, id: SheetId): Sheets {
  if (id === 'route') {
    // Closing the route sheet minimises the route (to the bar); it ends only through clearRoute.
    if (s.top === 'route') return { top: s.previous, previous: null, route: true, follow: s.follow }
    return s.previous === 'route' ? { ...s, previous: null } : s
  }
  if (s.top === id) return { top: s.previous, previous: null, route: s.route, follow: s.follow }
  if (s.previous === id) return { ...s, previous: null }
  return s
}

// Leaving the route sheet: minimise a plan, but with nothing planned (and not
// following) there is nothing to keep, so the route ends too.
export function leaveRoute(s: Sheets, planned: boolean): Sheets {
  // `previous === 'route'` with another window on top: the laptop panel shown beside it (see routeOpen).
  if (s.top !== 'route' && s.previous !== 'route') return s
  if (!planned && !s.follow) return clearRoute(s)
  return closeSheet(s, 'route')
}

// A route the sheets still hold but nothing is planned for (it was pushed out of the two-deep
// memory, or never found a way): with no sheet on top and not following there is no bar either,
// so it would only leave a ghost line and pins. End it.
export function settleRoute(s: Sheets, planned: boolean): Sheets {
  if (s.route && !s.follow && s.top === null && !planned) return clearRoute(s)
  return s
}

// End the route (and following), keeping any other sheet.
export function clearRoute(s: Sheets): Sheets {
  return {
    top: s.top === 'route' ? s.previous : s.top,
    previous: s.top === 'route' || s.previous === 'route' ? null : s.previous,
    route: false,
    follow: false,
  }
}

// Every sheet away, for the tour that points at the buttons under them. A planned route stays as its bar.
export function putAway(s: Sheets): Sheets {
  return { ...s, top: null, previous: null }
}

// The route is kept but shows only as the bar: no sheet on top, not following.
export function routeMinimised(s: Sheets): boolean {
  return s.route && !s.follow && s.top === null
}

// Swap the sheet on top in place, keeping what it covers.
export function replaceTop(s: Sheets, id: SheetId): Sheets {
  return { ...s, top: id }
}

export function held(s: Sheets, id: SheetId): boolean {
  return s.top === id || s.previous === id
}

// The recorded run drawn on top of the map, with everything else faded: the tapped one while its card is on top, or
// under a report about it. Any other sheet opened from the card has its own things to show (a slope section, a planned
// route) that the run would cover; it is lit again when its card returns. Never a hidden run, which is not drawn.
export function litDescent(s: Sheets, selected: number | null, hidden: readonly number[]): number | null {
  if (selected === null || hidden.includes(selected)) return null
  return s.top === 'descent' || (s.top === 'report' && s.previous === 'descent') ? selected : null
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

// Windows that sit beside the route panel on a laptop; the rest (account, day, sign-in, menus) cover it.
const BESIDE_ROUTE: readonly SheetId[] = ['group', 'pin', 'segment', 'descent', 'estimate', 'lift', 'meetSet', 'split', 'splitPick', 'shownDay']

// The route window (panel or card) is showing: on top, or, from 640 px, with a friends panel or a small
// card on top of it. On phones one window shows at a time, so opening anything else minimises the route.
export function routeOpen(s: Sheets, wide = false): boolean {
  if (!s.route) return false
  if (s.top === 'route') return true
  return wide && s.previous === 'route' && s.top !== null && BESIDE_ROUTE.includes(s.top)
}

export function routeCovered(s: Sheets, wide = false): boolean {
  return s.route && !routeOpen(s, wide)
}

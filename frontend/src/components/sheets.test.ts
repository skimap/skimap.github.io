import { describe, it, expect } from 'vitest'
import {
  NO_SHEETS,
  openSheet,
  putAway,
  closeSheet,
  isOpen,
  routeCovered,
  routeOpen,
  startFollowing,
  stopFollowing,
  backTarget,
  dropUnavailable,
  held,
  litDescent,
  replaceTop,
  leaveRoute,
  clearRoute,
  routeMinimised,
  settleRoute,
  type Sheets,
} from './sheets'

describe('the recorded run lit on the map', () => {
  const run = openSheet(NO_SHEETS, 'descent')

  it('is the tapped one while its card is open, also under a report', () => {
    expect(litDescent(run, 7, [])).toBe(7)
    expect(litDescent(openSheet(run, 'report'), 7, [])).toBe(7)
    expect(litDescent(NO_SHEETS, null, [])).toBeNull()
  })

  it('gives way to a slope section opened over it, and comes back with its card', () => {
    const over = openSheet(run, 'segment')
    expect(litDescent(over, 7, [])).toBeNull()
    expect(litDescent(closeSheet(over, 'segment'), 7, [])).toBe(7)
    expect(litDescent(openSheet(openSheet(NO_SHEETS, 'segment'), 'descent'), 7, [])).toBe(7)
  })

  it.each(['route', 'pin', 'group', 'layers'] as const)('gives way to %s opened from it, whose own things it would cover', id => {
    const over = openSheet(run, id)
    expect(litDescent(over, 7, [])).toBeNull()
    expect(litDescent(closeSheet(over, id), 7, [])).toBe(7)
  })

  it('is none once the run is hidden, so nothing fades for a run that is not drawn', () => {
    expect(litDescent(run, 7, [7])).toBeNull()
    expect(litDescent(run, 7, [8])).toBe(7)
  })
})

describe('sheets state', () => {
  const routeOnTop: Sheets = { top: 'route', previous: null, route: true, follow: false }
  const following: Sheets = { top: null, previous: null, route: true, follow: true }

  it('opening the route puts it on top with the route kept', () => {
    expect(openSheet(NO_SHEETS, 'route')).toEqual({ top: 'route', previous: null, route: true, follow: false })
  })

  it('opening a sheet over the route covers the route without dropping it', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(s).toEqual({ top: 'segment', previous: 'route', route: true, follow: false })
    expect(routeCovered(s)).toBe(true)
    expect(isOpen(s, 'route')).toBe(false)
  })

  it('closing the sheet on top reveals the route again', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(closeSheet(s, 'segment')).toEqual({ top: 'route', previous: null, route: true, follow: false })
  })

  it('an offline sheet over a covering segment returns to the segment, then the minimised route', () => {
    const covered = openSheet(routeOnTop, 'segment')
    const offline = openSheet(covered, 'offline')
    expect(offline).toEqual({ top: 'offline', previous: 'segment', route: true, follow: false })
    const back = closeSheet(offline, 'offline')
    expect(back).toEqual({ top: 'segment', previous: null, route: true, follow: false })
    expect(closeSheet(back, 'segment')).toEqual({ top: null, previous: null, route: true, follow: false })
  })

  it('a pin dropped over the route keeps the route', () => {
    const s = openSheet({ top: 'route', previous: null, route: true, follow: false }, 'pin')
    expect(s).toEqual({ top: 'pin', previous: 'route', route: true, follow: false })
    expect(closeSheet(s, 'pin')).toEqual({ top: 'route', previous: null, route: true, follow: false })
  })

  it('more > offline remembers More, and closing returns to it', () => {
    const s = openSheet(openSheet(NO_SHEETS, 'more'), 'offline')
    expect(s).toEqual({ top: 'offline', previous: 'more', route: false, follow: false })
    expect(closeSheet(s, 'offline')).toEqual({ top: 'more', previous: null, route: false, follow: false })
  })

  it('a third sheet replaces previous with the current top', () => {
    const s = openSheet(openSheet(openSheet(NO_SHEETS, 'more'), 'offline'), 'info')
    expect(s).toEqual({ top: 'info', previous: 'offline', route: false, follow: false })
    expect(closeSheet(s, 'info')).toEqual({ top: 'offline', previous: null, route: false, follow: false })
  })

  it('opening the sheet already on top changes nothing', () => {
    const s = openSheet(NO_SHEETS, 'more')
    expect(openSheet(s, 'more')).toBe(s)
  })

  it('closing the sheet that is previous just forgets it', () => {
    const s: Sheets = { top: 'segment', previous: 'descent', route: false, follow: false }
    expect(closeSheet(s, 'descent')).toEqual({ top: 'segment', previous: null, route: false, follow: false })
  })

  it('run card to segment card and back', () => {
    const s = openSheet(openSheet(NO_SHEETS, 'descent'), 'segment')
    expect(held(s, 'descent')).toBe(true)
    expect(closeSheet(s, 'segment').top).toBe('descent')
  })

  it('sign-in swaps in place', () => {
    const s = replaceTop(openSheet(openSheet(NO_SHEETS, 'more'), 'signIn'), 'account')
    expect(s).toEqual({ top: 'account', previous: 'more', route: false, follow: false })
  })

  it('a sheet closed over a following route shows the bar', () => {
    const s: Sheets = { top: 'more', previous: null, route: true, follow: true }
    expect(closeSheet(s, 'more').top).toBe(null)
  })

  describe('dropUnavailable', () => {
    const noAccount = (id: string) => id !== 'account'
    it('an unavailable top gives way to previous', () => {
      const s: Sheets = { top: 'account', previous: 'more', route: false, follow: false }
      expect(dropUnavailable(s, noAccount)).toEqual({ top: 'more', previous: null, route: false, follow: false })
    })
    it('an unavailable top with nothing under it closes', () => {
      expect(dropUnavailable({ top: 'account', previous: null, route: false, follow: false }, noAccount).top).toBe(null)
    })
    it('an unavailable previous is cleared', () => {
      const s: Sheets = { top: 'reports', previous: 'account', route: false, follow: false }
      expect(dropUnavailable(s, noAccount)).toEqual({ top: 'reports', previous: null, route: false, follow: false })
    })
    it('returns the same object when nothing changes', () => {
      const s: Sheets = { top: 'more', previous: null, route: false, follow: false }
      expect(dropUnavailable(s, noAccount)).toBe(s)
    })
  })

  it('closing the route sheet keeps the route and shows no sheet', () => {
    expect(closeSheet(routeOnTop, 'route')).toEqual({ top: null, previous: null, route: true, follow: false })
  })

  it('closing the route sheet returns to the sheet it was opened from', () => {
    const s: Sheets = { top: 'route', previous: 'pin', route: true, follow: false }
    expect(closeSheet(s, 'route')).toEqual({ top: 'pin', previous: null, route: true, follow: false })
  })

  it('closing the route sheet while following returns to the pin it was opened over', () => {
    const s: Sheets = { top: 'route', previous: 'pin', route: true, follow: true }
    expect(closeSheet(s, 'route')).toEqual({ top: 'pin', previous: null, route: true, follow: true })
  })

  it('a sheet closed over a minimised route does not reopen the route sheet', () => {
    const s: Sheets = { top: 'pin', previous: null, route: true, follow: false }
    expect(closeSheet(s, 'pin')).toEqual({ top: null, previous: null, route: true, follow: false })
  })

  describe('leaving and clearing the route', () => {
    it('leaveRoute with nothing planned clears the route', () => {
      expect(leaveRoute(routeOnTop, false)).toEqual({ top: null, previous: null, route: false, follow: false })
    })
    it('leaveRoute with a plan minimises it', () => {
      expect(leaveRoute(routeOnTop, true)).toEqual({ top: null, previous: null, route: true, follow: false })
    })
    it('leaveRoute while following keeps the route even with no plan', () => {
      const s: Sheets = { top: 'route', previous: null, route: true, follow: true }
      expect(leaveRoute(s, false)).toEqual({ top: null, previous: null, route: true, follow: true })
    })
    it('leaveRoute changes nothing when the route is not on top or beside', () => {
      const s: Sheets = { top: 'segment', previous: 'pin', route: true, follow: false }
      expect(leaveRoute(s, false)).toBe(s)
    })
    it('clearRoute from a pin opened over the route keeps the pin', () => {
      const s: Sheets = { top: 'pin', previous: 'route', route: true, follow: false }
      expect(clearRoute(s)).toEqual({ top: 'pin', previous: null, route: false, follow: false })
    })
    it('clearRoute from the route sheet takes the sheet under it, and stops following', () => {
      expect(clearRoute({ top: 'route', previous: 'pin', route: true, follow: true })).toEqual({ top: 'pin', previous: null, route: false, follow: false })
      expect(clearRoute(routeOnTop)).toEqual(NO_SHEETS)
    })
    it('routeMinimised: the route kept, not followed, no sheet on top', () => {
      expect(routeMinimised({ top: null, previous: null, route: true, follow: false })).toBe(true)
      expect(routeMinimised(following)).toBe(false)
      expect(routeMinimised(routeOnTop)).toBe(false)
      expect(routeMinimised({ top: 'pin', previous: null, route: true, follow: false })).toBe(false)
      expect(routeMinimised(NO_SHEETS)).toBe(false)
    })
  })

  it('closing a sheet that is not on top changes nothing', () => {
    const s: Sheets = { top: 'segment', previous: null, route: true, follow: false }
    expect(closeSheet(s, 'offline')).toEqual(s)
    expect(closeSheet(s, 'pin')).toEqual(s)
  })

  it('without a route, sheets replace each other and close to nothing', () => {
    const descent = openSheet(NO_SHEETS, 'descent')
    const segment = openSheet(descent, 'segment')
    expect(segment.top).toBe('segment')
    expect(closeSheet(segment, 'segment')).toEqual({ ...NO_SHEETS, top: 'descent' })
  })

  it('isOpen is true only for the sheet on top', () => {
    expect(isOpen(routeOnTop, 'route')).toBe(true)
    expect(isOpen(NO_SHEETS, 'route')).toBe(false)
  })

  it('routeCovered is false with no route or with the route on top', () => {
    expect(routeCovered(NO_SHEETS)).toBe(false)
    expect(routeCovered(routeOnTop)).toBe(false)
  })

  it('NO_SHEETS cannot be changed and is not following', () => {
    expect(Object.isFrozen(NO_SHEETS)).toBe(true)
    expect(NO_SHEETS.follow).toBe(false)
  })

  describe('following a route', () => {
    it('startFollowing needs a route and collapses to the bar', () => {
      expect(startFollowing(routeOnTop)).toEqual(following)
      expect(startFollowing(NO_SHEETS)).toEqual(NO_SHEETS)
    })

    it('stopFollowing clears follow and opens the route when nothing is on top', () => {
      expect(stopFollowing(following)).toEqual({ top: 'route', previous: null, route: true, follow: false })
    })

    it('stopFollowing keeps a sheet that is on top', () => {
      const s: Sheets = { top: 'segment', previous: null, route: true, follow: true }
      expect(stopFollowing(s)).toEqual({ top: 'segment', previous: null, route: true, follow: false })
    })

    it('opening a sheet while following keeps follow', () => {
      expect(openSheet(following, 'segment')).toEqual({ top: 'segment', previous: null, route: true, follow: true })
    })

    it('opening the route while following keeps follow', () => {
      expect(openSheet(following, 'route')).toEqual({ top: 'route', previous: null, route: true, follow: true })
    })

    it('dropping a pin while following keeps the route', () => {
      expect(openSheet(following, 'pin')).toEqual({ top: 'pin', previous: null, route: true, follow: true })
    })

    it('closing the route while following collapses to the bar and keeps follow', () => {
      const followingRoute: Sheets = { top: 'route', previous: null, route: true, follow: true }
      expect(closeSheet(followingRoute, 'route')).toEqual(following)
    })

    it('closing a covering sheet while following returns to the bar', () => {
      const covered: Sheets = { top: 'segment', previous: null, route: true, follow: true }
      expect(closeSheet(covered, 'segment')).toEqual({ top: null, previous: null, route: true, follow: true })
    })

    it('backTarget is close-top while the route sheet is expanded, then stop-follow at the bar', () => {
      const expanded = openSheet(following, 'route')
      expect(expanded).toEqual({ top: 'route', previous: null, route: true, follow: true })
      expect(backTarget(expanded)).toBe('close-top')
      const collapsed = closeSheet(expanded, 'route')
      expect(collapsed).toEqual({ top: null, previous: null, route: true, follow: true })
      expect(backTarget(collapsed)).toBe('stop-follow')
    })

    it('backTarget is none when not following and nothing is covering the route', () => {
      expect(backTarget(NO_SHEETS)).toBe('none')
      expect(backTarget(routeOnTop)).toBe('none')
    })

    it('backTarget is stop-follow when following at the bar', () => {
      expect(backTarget(following)).toBe('stop-follow')
    })

    it('with a pin over the bar, back closes the pin first, then stops following', () => {
      const pinned = openSheet(following, 'pin')
      expect(backTarget(pinned)).toBe('close-top')
      const afterClose = closeSheet(pinned, 'pin')
      expect(backTarget(afterClose)).toBe('stop-follow')
    })
  })

  describe('meetSet', () => {
    it('opens like info: keeps the route and the follow state', () => {
      expect(openSheet(NO_SHEETS, 'meetSet')).toEqual({ top: 'meetSet', previous: null, route: false, follow: false })
      const s = openSheet(routeOnTop, 'meetSet')
      expect(s).toEqual({ top: 'meetSet', previous: 'route', route: true, follow: false })
      expect(routeCovered(s)).toBe(true)
    })
    it('closing it reveals the route, or the bar while following', () => {
      expect(closeSheet(openSheet(routeOnTop, 'meetSet'), 'meetSet')).toEqual({ top: 'route', previous: null, route: true, follow: false })
      expect(closeSheet(openSheet(following, 'meetSet'), 'meetSet')).toEqual({ top: null, previous: null, route: true, follow: true })
    })
  })

  describe('sun', () => {
    it('keeps a planned route and a followed route underneath, like segment', () => {
      expect(openSheet(routeOnTop, 'sun')).toEqual({ top: 'sun', previous: 'route', route: true, follow: false })
      expect(openSheet(following, 'sun')).toEqual({ top: 'sun', previous: null, route: true, follow: true })
    })
  })
  it('Route opened from More returns to More when closed, keeping the route minimised', () => {
    const s = openSheet(openSheet(NO_SHEETS, 'more'), 'route')
    expect(s.top).toBe('route')
    expect(closeSheet(s, 'route')).toEqual({ top: 'more', previous: null, route: true, follow: false })
  })

  it('Layers over a followed route returns to the same following state', () => {
    const f: Sheets = { top: null, previous: null, route: true, follow: true }
    const open = openSheet(f, 'layers')
    expect(backTarget(open)).toBe('close-top')
    expect(closeSheet(open, 'layers')).toEqual(f)
    const more = openSheet(f, 'more')
    expect(closeSheet(more, 'more')).toEqual(f)
  })

  it('a route pushed out of the two-deep stack with nothing planned ends, a planned one is kept', () => {
    // route > segment > descent, then close twice: nothing on top, route flag still set
    let s = openSheet(openSheet(openSheet(NO_SHEETS, 'route'), 'segment'), 'descent')
    s = closeSheet(closeSheet(s, 'descent'), 'segment')
    expect(s).toEqual({ top: null, previous: null, route: true, follow: false })
    expect(settleRoute(s, true)).toBe(s)
    expect(settleRoute(s, false)).toEqual(NO_SHEETS)
  })

  it('settleRoute leaves a covered, following or open route alone', () => {
    const covered: Sheets = { top: 'segment', previous: 'route', route: true, follow: false }
    expect(settleRoute(covered, false)).toBe(covered)
    const following: Sheets = { top: null, previous: null, route: true, follow: true }
    expect(settleRoute(following, false)).toBe(following)
    const open: Sheets = { top: 'route', previous: null, route: true, follow: false }
    expect(settleRoute(open, false)).toBe(open)
  })
})

describe('route beside other windows (wide)', () => {
  const group: Sheets = { top: 'group', previous: 'route', route: true, follow: false }
  it('on a laptop the route stays open under the friends panel and small cards, and is covered by modals', () => {
    for (const top of ['group', 'pin', 'segment', 'descent', 'estimate', 'lift', 'meetSet', 'split', 'splitPick'] as const) {
      const s = { ...group, top }
      expect(routeOpen(s, true)).toBe(true)
      expect(routeCovered(s, true)).toBe(false)
    }
    for (const top of ['account', 'day', 'signIn'] as const) {
      expect(routeOpen({ ...group, top }, true)).toBe(false)
      expect(routeCovered({ ...group, top }, true)).toBe(true)
    }
  })
  it('on a phone opening friends covers the route (it shows as the bar when the friends close)', () => {
    expect(routeOpen(group, false)).toBe(false)
    expect(routeCovered(group, false)).toBe(true)
    expect(routeCovered(group)).toBe(true)
  })
  it('route on top is open on both; no route or a minimised one is never open', () => {
    const top: Sheets = { top: 'route', previous: null, route: true, follow: false }
    expect(routeOpen(top, true)).toBe(true)
    expect(routeOpen(top, false)).toBe(true)
    expect(routeOpen({ ...group, route: false }, true)).toBe(false)
    expect(routeOpen({ top: 'group', previous: null, route: true, follow: false }, true)).toBe(false)
  })
  it('opening friends over the open route keeps it for the panel, closing friends goes back to it', () => {
    const s = openSheet(openSheet(NO_SHEETS, 'route'), 'group')
    expect(routeOpen(s, true)).toBe(true)
    expect(closeSheet(s, 'group')).toEqual({ top: 'route', previous: null, route: true, follow: false })
  })
  it('closing the route beside friends minimises it and keeps the friends', () => {
    expect(leaveRoute(group, true)).toEqual({ top: 'group', previous: null, route: true, follow: false })
    expect(routeOpen(leaveRoute(group, true), true)).toBe(false)
    expect(leaveRoute(group, false)).toEqual({ top: 'group', previous: null, route: false, follow: false })
  })
})

describe('route and friends on a laptop under 1100 px', () => {
  it('opening friends minimises the route and closing friends does not bring it back', () => {
    const routeTop = openSheet(NO_SHEETS, 'route')
    const s = openSheet(routeTop, 'group', { wideNarrow: true })
    expect(s).toEqual({ top: 'group', previous: null, route: true, follow: false })
    expect(routeOpen(s, false)).toBe(false)
    const back = closeSheet(s, 'group')
    expect(back).toEqual({ top: null, previous: null, route: true, follow: false })
    expect(routeMinimised(back)).toBe(true)
  })
  it('other windows and the side-by-side width keep the usual stacking', () => {
    const routeTop = openSheet(NO_SHEETS, 'route')
    expect(openSheet(routeTop, 'group')).toEqual({ top: 'group', previous: 'route', route: true, follow: false })
    expect(openSheet(routeTop, 'pin', { wideNarrow: true }).previous).toBe('route')
  })
})

describe('putAway', () => {
  it('closes every sheet and keeps a planned route and following', () => {
    const over = openSheet(openSheet(NO_SHEETS, 'route'), 'more')
    expect(putAway(over)).toEqual({ top: null, previous: null, route: true, follow: false })
    expect(putAway(openSheet(startFollowing(openSheet(NO_SHEETS, 'route')), 'more'))).toEqual({ top: null, previous: null, route: true, follow: true })
  })
})

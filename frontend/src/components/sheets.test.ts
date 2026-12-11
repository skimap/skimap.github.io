import { describe, it, expect } from 'vitest'
import {
  NO_SHEETS,
  openSheet,
  closeSheet,
  isOpen,
  routeCovered,
  startFollowing,
  stopFollowing,
  backTarget,
  type Sheets,
} from './sheets'

describe('sheets state', () => {
  const routeOnTop: Sheets = { top: 'route', route: true, follow: false }
  const following: Sheets = { top: null, route: true, follow: true }

  it('opening the route puts it on top with the route kept', () => {
    expect(openSheet(NO_SHEETS, 'route')).toEqual({ top: 'route', route: true, follow: false })
  })

  it('opening a sheet over the route covers the route without dropping it', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(s).toEqual({ top: 'segment', route: true, follow: false })
    expect(routeCovered(s)).toBe(true)
    expect(isOpen(s, 'route')).toBe(false)
  })

  it('closing the sheet on top reveals the route again', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(closeSheet(s, 'segment')).toEqual({ top: 'route', route: true, follow: false })
  })

  it('an offline sheet over a covering segment returns to the route when closed', () => {
    const covered = openSheet(routeOnTop, 'segment')
    const offline = openSheet(covered, 'offline')
    expect(offline).toEqual({ top: 'offline', route: true, follow: false })
    expect(closeSheet(offline, 'offline')).toEqual({ top: 'route', route: true, follow: false })
  })

  it('dropping a pin over the route ends the route', () => {
    expect(openSheet(routeOnTop, 'pin')).toEqual({ top: 'pin', route: false, follow: false })
  })

  it('closing the route when it is on top clears everything', () => {
    expect(closeSheet(routeOnTop, 'route')).toEqual(NO_SHEETS)
  })

  it('closing the route while a segment covers it ends the route but keeps the segment', () => {
    expect(closeSheet({ top: 'segment', route: true, follow: false }, 'route')).toEqual({
      top: 'segment',
      route: false,
      follow: false,
    })
  })

  it('closing a sheet that is not on top changes nothing', () => {
    const s: Sheets = { top: 'segment', route: true, follow: false }
    expect(closeSheet(s, 'offline')).toEqual(s)
    expect(closeSheet(s, 'pin')).toEqual(s)
  })

  it('without a route, sheets replace each other and close to nothing', () => {
    const descent = openSheet(NO_SHEETS, 'descent')
    const segment = openSheet(descent, 'segment')
    expect(segment.top).toBe('segment')
    expect(closeSheet(segment, 'segment')).toEqual(NO_SHEETS)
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
      expect(stopFollowing(following)).toEqual({ top: 'route', route: true, follow: false })
    })

    it('stopFollowing keeps a sheet that is on top', () => {
      const s: Sheets = { top: 'segment', route: true, follow: true }
      expect(stopFollowing(s)).toEqual({ top: 'segment', route: true, follow: false })
    })

    it('opening a sheet while following keeps follow', () => {
      expect(openSheet(following, 'segment')).toEqual({ top: 'segment', route: true, follow: true })
    })

    it('opening the route while following keeps follow', () => {
      expect(openSheet(following, 'route')).toEqual({ top: 'route', route: true, follow: true })
    })

    it('dropping a pin while following keeps the route', () => {
      expect(openSheet(following, 'pin')).toEqual({ top: 'pin', route: true, follow: true })
    })

    it('closing the route while following collapses to the bar and keeps follow', () => {
      const followingRoute: Sheets = { top: 'route', route: true, follow: true }
      expect(closeSheet(followingRoute, 'route')).toEqual(following)
      const covered: Sheets = { top: 'segment', route: true, follow: true }
      expect(closeSheet(covered, 'route')).toEqual(following)
    })

    it('closing a covering sheet while following returns to the bar', () => {
      const covered: Sheets = { top: 'segment', route: true, follow: true }
      expect(closeSheet(covered, 'segment')).toEqual({ top: null, route: true, follow: true })
    })

    it('backTarget is close-top while the route sheet is expanded, then stop-follow at the bar', () => {
      const expanded = openSheet(following, 'route')
      expect(expanded).toEqual({ top: 'route', route: true, follow: true })
      expect(backTarget(expanded)).toBe('close-top')
      const collapsed = closeSheet(expanded, 'route')
      expect(collapsed).toEqual({ top: null, route: true, follow: true })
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
      expect(openSheet(NO_SHEETS, 'meetSet')).toEqual({ top: 'meetSet', route: false, follow: false })
      const s = openSheet(routeOnTop, 'meetSet')
      expect(s).toEqual({ top: 'meetSet', route: true, follow: false })
      expect(routeCovered(s)).toBe(true)
    })
    it('closing it reveals the route, or the bar while following', () => {
      expect(closeSheet(openSheet(routeOnTop, 'meetSet'), 'meetSet')).toEqual({ top: 'route', route: true, follow: false })
      expect(closeSheet(openSheet(following, 'meetSet'), 'meetSet')).toEqual({ top: null, route: true, follow: true })
    })
  })

  describe('sun', () => {
    it('keeps a planned route and a followed route underneath, like segment', () => {
      expect(openSheet(routeOnTop, 'sun')).toEqual({ top: 'sun', route: true, follow: false })
      expect(openSheet(following, 'sun')).toEqual({ top: 'sun', route: true, follow: true })
    })
  })
  it('More replaced by Route does not come back when Route closes', () => {
    const s = openSheet(openSheet(NO_SHEETS, 'more'), 'route')
    expect(s.top).toBe('route')
    expect(closeSheet(s, 'route').top).toBe(null)
  })

  it('Layers over a followed route returns to the same following state', () => {
    const f: Sheets = { top: null, route: true, follow: true }
    const open = openSheet(f, 'layers')
    expect(backTarget(open)).toBe('close-top')
    expect(closeSheet(open, 'layers')).toEqual(f)
    const more = openSheet(f, 'more')
    expect(closeSheet(more, 'more')).toEqual(f)
  })
})

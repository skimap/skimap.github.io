import { describe, it, expect } from 'vitest'
import {
  NO_SHEETS,
  openSheet,
  closeSheet,
  isOpen,
  routeCovered,
  type Sheets,
} from './sheets'

describe('sheets state', () => {
  const routeOnTop: Sheets = { top: 'route', route: true }

  it('opening the route puts it on top with the route kept', () => {
    expect(openSheet(NO_SHEETS, 'route')).toEqual({ top: 'route', route: true })
  })

  it('opening a sheet over the route covers the route without dropping it', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(s).toEqual({ top: 'segment', route: true })
    expect(routeCovered(s)).toBe(true)
    expect(isOpen(s, 'route')).toBe(false)
  })

  it('closing the sheet on top reveals the route again', () => {
    const s = openSheet(routeOnTop, 'segment')
    expect(closeSheet(s, 'segment')).toEqual({ top: 'route', route: true })
  })

  it('an offline sheet over a covering segment returns to the route when closed', () => {
    const covered = openSheet(routeOnTop, 'segment')
    const offline = openSheet(covered, 'offline')
    expect(offline).toEqual({ top: 'offline', route: true })
    expect(closeSheet(offline, 'offline')).toEqual({ top: 'route', route: true })
  })

  it('dropping a pin over the route ends the route', () => {
    expect(openSheet(routeOnTop, 'pin')).toEqual({ top: 'pin', route: false })
  })

  it('closing the route when it is on top clears everything', () => {
    expect(closeSheet(routeOnTop, 'route')).toEqual(NO_SHEETS)
  })

  it('closing the route while a segment covers it ends the route but keeps the segment', () => {
    expect(closeSheet({ top: 'segment', route: true }, 'route')).toEqual({
      top: 'segment',
      route: false,
    })
  })

  it('closing a sheet that is not on top changes nothing', () => {
    const s: Sheets = { top: 'segment', route: true }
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

  it('NO_SHEETS cannot be changed', () => {
    expect(Object.isFrozen(NO_SHEETS)).toBe(true)
  })
})

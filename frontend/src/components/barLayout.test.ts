import { describe, it, expect } from 'vitest'
import { attributionBottom, barBottom, legendForm, legendStartsOpen, legendLift, locatePadding, openingPadding, attributionRight, sunCardBottom } from './barLayout'

describe('barLayout', () => {
  it('leaves the bar in place without a panel', () => {
    expect(barBottom(0, false)).toBeUndefined()
  })
  it('puts the bar above the panel on phones and on wide screens', () => {
    expect(barBottom(180, false)).toBe('188px')
    expect(barBottom(180, true)).toBe('220px')
  })
  it('lifts the key above the bar and the panel on phones', () => {
    expect(legendLift({barShown: true, barHeight: 72, panelHeight: 180, wide: false})).toBe(252)
    expect(legendLift({barShown: true, barHeight: 72, panelHeight: 180, wide: true})).toBe(72)
    expect(legendLift({barShown: false, barHeight: 0, panelHeight: 180, wide: false})).toBe(188)
    expect(legendLift({barShown: false, barHeight: 0, panelHeight: 180, wide: true})).toBe(0)
  })
  it('pads the locate fit by the bar and the panel', () => {
    expect(locatePadding({barShown: true, barHeight: 72, panelHeight: 180})).toBe(252)
    expect(locatePadding({barShown: false, barHeight: 72, panelHeight: 180})).toBe(0)
  })
  it('stacks the bars above the phone bottom bar', () => {
    expect(barBottom(0, false, true)).toBe('calc(64px + env(safe-area-inset-bottom))')
    expect(barBottom(180, false, true)).toBe('calc(244px + env(safe-area-inset-bottom))')
    expect(barBottom(0, true, true)).toBeUndefined()
  })
  it('lifts the key above the bottom bar, the bars and the panel', () => {
    expect(legendLift({barShown: false, barHeight: 0, panelHeight: 0, wide: false, bottomBar: true})).toBe(64)
    expect(legendLift({barShown: true, barHeight: 72, panelHeight: 0, wide: false, bottomBar: true})).toBe(128)
    expect(legendLift({barShown: true, barHeight: 72, panelHeight: 180, wide: false, bottomBar: true})).toBe(308)
    expect(legendLift({barShown: false, barHeight: 0, panelHeight: 180, wide: false, bottomBar: true})).toBe(244)
    expect(legendLift({barShown: false, barHeight: 0, panelHeight: 0, wide: true, bottomBar: true})).toBe(0)
  })
  it('pads the locate fit by the bottom bar as well', () => {
    expect(locatePadding({barShown: true, barHeight: 72, panelHeight: 0, bottomBar: true})).toBe(128)
    expect(locatePadding({barShown: false, barHeight: 0, panelHeight: 0, bottomBar: true})).toBe(0)
  })
  it('keeps the credits button above the panel and the phone bottom bar', () => {
    expect(attributionBottom({panelHeight: 0, wide: false, bottomBar: false})).toBeUndefined()
    expect(attributionBottom({panelHeight: 180, wide: false, bottomBar: false})).toBe('180px')
    expect(attributionBottom({panelHeight: 180, wide: true, bottomBar: false})).toBe('212px')
    expect(attributionBottom({panelHeight: 0, wide: false, bottomBar: true})).toBe('calc(56px + env(safe-area-inset-bottom))')
    expect(attributionBottom({panelHeight: 180, wide: false, bottomBar: true})).toBe('calc(236px + env(safe-area-inset-bottom))')
    expect(attributionBottom({panelHeight: 0, wide: false, bottomBar: true, barShown: true, barHeight: 60})).toBe('calc(116px + env(safe-area-inset-bottom))')
    expect(attributionBottom({panelHeight: 0, wide: false, bottomBar: true, barShown: false, barHeight: 60})).toBe('calc(56px + env(safe-area-inset-bottom))')
  })
  it('shows the key as a card only where it fits beside a left panel, else as the compact bar', () => {
    expect(legendForm(false, 390, 0)).toBe('bar')
    expect(legendForm(true, 1440, 0)).toBe('card')
    expect(legendForm(true, 640, 0)).toBe('card')
    expect(legendForm(true, 1024, 436)).toBe('card')
    // a 420 px route panel at 640 px leaves 204 px: the 256 px card would run off the screen
    expect(legendForm(true, 640, 436)).toBe('bar')
    expect(legendForm(true, 700, 436)).toBe('bar')
    expect(legendForm(true, 720, 436)).toBe('card')
    // a right panel takes room the same way
    expect(legendForm(true, 640, 0, 436)).toBe('bar')
    expect(legendForm(true, 1024, 0, 436)).toBe('card')
  })
  it('a closed card is wider by its colour strip', () => {
    expect(legendForm(true, 720, 436, 0, true)).toBe('bar')
    expect(legendForm(true, 780, 436, 0, true)).toBe('card')
    expect(legendForm(true, 640, 0, 0, true)).toBe('card')
  })
  it('moves the credits button clear of a right panel', () => {
    expect(attributionRight(0)).toBeUndefined()
    expect(attributionRight(420)).toBe('420px')
  })
})

describe('sunCardBottom', () => {
  it('lies on the panel on a phone, home indicator included', () => {
    expect(sunCardBottom({panelHeight: 200, wide: false, viewportWidth: 375, bottomBar: true})).toBe('calc(256px + env(safe-area-inset-bottom))')
  })
  it('without the bottom bar the panel itself holds the room for the home indicator', () => {
    expect(sunCardBottom({panelHeight: 200, wide: false, viewportWidth: 375, bottomBar: false})).toBe('200px')
  })
  it('follows the panel where it stands above the layer switch', () => {
    expect(sunCardBottom({panelHeight: 200, wide: true, viewportWidth: 812, bottomBar: false})).toBe('300px')
    expect(sunCardBottom({panelHeight: 200, wide: true, viewportWidth: 820, bottomBar: false})).toBe('240px')
  })
  it('is unset with no panel', () => {
    expect(sunCardBottom({panelHeight: 0, wide: true, viewportWidth: 1280, bottomBar: false})).toBeUndefined()
  })
})

describe('the first view', () => {
  it.each([[1440, 900, true], [1024, 768, true], [844, 390, false], [768, 1024, false], [1280, 600, false], [390, 844, false]])(
    'at %dx%d the key starts open: %s', (w, h, open) => expect(legendStartsOpen(w, h)).toBe(open))
  it('leaves room for the key only where it starts open', () => {
    expect(openingPadding(1440, 900)).toEqual({top: 60, right: 20, bottom: 40, left: 300})
    expect(openingPadding(390, 844)).toEqual({top: 60, right: 10, bottom: 80, left: 10})
  })
})

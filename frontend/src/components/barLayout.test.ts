import { describe, it, expect } from 'vitest'
import { attributionBottom, barBottom, legendLift, locatePadding } from './barLayout'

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
  })
})

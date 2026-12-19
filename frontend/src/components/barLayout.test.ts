import { describe, it, expect } from 'vitest'
import { barBottom, legendLift, locatePadding } from './barLayout'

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
})

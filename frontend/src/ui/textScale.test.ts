import {describe, expect, it} from 'vitest'
import {textScaleFrom} from './textScale'

describe('textScaleFrom', () => {
  it('is 1 at the default size', () => {
    expect(textScaleFrom(17)).toBe(1)
    expect(textScaleFrom(16)).toBe(1)
  })
  it('scales with the phone text size', () => {
    expect(textScaleFrom(25.5)).toBe(1.5)
  })
  it('clamps to 2 and ignores non-finite values', () => {
    expect(textScaleFrom(40)).toBe(2)
    expect(textScaleFrom(NaN)).toBe(1)
  })
})

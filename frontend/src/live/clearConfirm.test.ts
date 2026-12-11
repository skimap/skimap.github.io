import {describe, expect, it} from 'vitest'
import {CLEAR_CONFIRM_MS, armed, expire, tapClear} from './clearConfirm'

describe('clear confirm', () => {
  it('the first tap arms and does not clear', () => {
    expect(tapClear(null, 'm1')).toEqual({state: 'm1', clear: false})
  })
  it('the second tap on the same meet clears and disarms', () => {
    expect(tapClear('m1', 'm1')).toEqual({state: null, clear: true})
  })
  it('a tap after the meet changed arms again instead of clearing', () => {
    expect(tapClear('m1', 'm2')).toEqual({state: 'm2', clear: false})
  })
  it('is armed only for the current meet', () => {
    expect(armed('m1', 'm1')).toBe(true)
    expect(armed('m1', 'm2')).toBe(false)
    expect(armed('m1', null)).toBe(false)
    expect(armed(null, 'm1')).toBe(false)
  })
  it('expires back to idle after 4 s', () => {
    expect(CLEAR_CONFIRM_MS).toBe(4000)
    expect(expire()).toBeNull()
  })
})

import {describe, expect, it} from 'vitest'
import {dayOk, localToday} from './dayDate'

describe('the date of a ski day', () => {
  it('today is the phone\'s own day, not the day in UTC', () => {
    expect(localToday(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05')
    expect(localToday(new Date(2026, 11, 24, 23, 59))).toBe('2026-12-24')
  })
  it('takes a real day between 2000 and today', () => {
    for (const d of ['2000-01-01', '2025-02-14', '2026-12-24']) expect(dayOk(d, '2026-12-24'), d).toBe(true)
  })
  it('refuses an empty, half-typed, impossible, too old or coming day', () => {
    for (const d of ['', '0202-02-14', '1999-12-31', '2026-02-30', '2026-12-25', '2031-01-01', 'today']) expect(dayOk(d, '2026-12-24'), d).toBe(false)
  })
})

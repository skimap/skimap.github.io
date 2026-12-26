import {describe, expect, it} from 'vitest'
import {backupSummary, NIGHTS} from './backup'

// Local times, whatever the machine's zone.
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m)
const copies = (...days: number[]) => days.map(d => at(d, 5, 24).toISOString())
const range = (a: number, b: number) => Array.from({length: b - a + 1}, (_, i) => a + i)

describe('backupSummary', () => {
  it('has nothing to say without a copy', () => {
    expect(backupSummary([], at(26, 16))).toBeNull()
    expect(backupSummary(['nonsense'], at(26, 16))).toBeNull()
  })
  it('counts today when its copy is there', () => {
    const s = backupSummary(copies(...range(1, 16), ...range(18, 26)), at(26, 16))!
    expect(s).toMatchObject({late: false, daysAgo: 0, count: 25, endsToday: true})
    expect(s.nights).toHaveLength(NIGHTS)
    expect(s.nights.map(n => n[0]).join('')).toBe('ssssmsssssssss')
    expect([s.from.getDate(), s.to.getDate()]).toEqual([13, 26])
  })
  it('does not call today missed while its copy may still come', () => {
    const s = backupSummary(copies(...range(1, 25)), at(26, 1))!
    expect(s).toMatchObject({late: false, daysAgo: 1, endsToday: false})
    expect(s.nights.every(n => n === 'saved')).toBe(true)
    expect([s.from.getDate(), s.to.getDate()]).toEqual([12, 25])
  })
  it('is late after 36 hours, and marks the nights since', () => {
    expect(backupSummary(copies(24), at(25, 17, 23))!.late).toBe(false)
    expect(backupSummary(copies(24), at(25, 17, 25))!.late).toBe(true)
    const s = backupSummary(copies(...range(1, 23)), at(26, 16))!
    expect(s).toMatchObject({late: true, daysAgo: 3, endsToday: true})
    expect(s.nights.slice(-4)).toEqual(['saved', 'late', 'late', 'late'])
  })
  it('does not call the nights before the oldest copy missed', () => {
    const s = backupSummary(copies(26, 24), at(26, 16))! // any order
    expect(s.nights.slice(-4)).toEqual(['before', 'saved', 'missed', 'saved'])
  })
})

import {describe, expect, it} from 'vitest'
import type {DescentStats} from './descents'
import {isOld, lastWinter, winterName} from './freshness'

const d = (id: number, season?: number) => ({id, season, file: 'a.gpx', date: null, len: 1, drop: 1, avg: 1, max: 1}) as DescentStats

describe('winterName', () => {
    it('names a winter by both of its years', () => {
        expect(winterName(2027)).toBe('2026/27')
        expect(winterName(2000)).toBe('1999/00')
        expect(winterName(2009)).toBe('2008/09')
    })
})

describe('lastWinter', () => {
    const stats = [d(1, 2019), d(2, 2024), d(3, 2027), d(4, 0), d(5)]
    it('is the latest season among the segment\'s descents', () => {
        expect(lastWinter([1, 2], stats)).toBe(2024)
        expect(lastWinter([3, 1], stats)).toBe(2027)
    })
    it('says nothing without a season', () => {
        expect(lastWinter([4, 5], stats)).toBeNull()
    })
    it('says nothing without descents', () => {
        expect(lastWinter([], stats)).toBeNull()
        expect(lastWinter([99], stats)).toBeNull()
    })
})

describe('isOld', () => {
    const now = new Date(2026, 11, 23) // winter 2026/27
    it('is not old at 3 winters and old at 4', () => {
        expect(isOld(2027, now)).toBe(false)
        expect(isOld(2024, now)).toBe(false)
        expect(isOld(2023, now)).toBe(true)
    })
    it('starts a new winter on 1 September', () => {
        expect(isOld(2023, new Date(2026, 7, 31, 23, 59))).toBe(false)
        expect(isOld(2023, new Date(2026, 8, 1))).toBe(true)
    })
})

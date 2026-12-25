import {describe, expect, it} from 'vitest'
import {departure} from './plan'

const at = (h: number, m = 0, day = 24) => new Date(2026, 11, day, h, m)
const plan = (now: Date, over: object = {}) => departure(now, {leave: null, close: '16:00', lifts: true, ...over})

describe('departure', () => {
    it('is now while the lifts run, and for a way without lifts', () => {
        expect(plan(at(13))).toEqual({at: at(13), why: 'now'})
        expect(plan(at(20), {lifts: false})).toEqual({at: at(20), why: 'now'})
    })
    it('is the next morning once the lifts have stopped', () => {
        expect(plan(at(20, 10))).toEqual({at: at(9, 0, 25), why: 'stopped'})
        expect(plan(at(0, 26))).toEqual({at: at(9), why: 'stopped'})
    })
    it('is the chosen time, tomorrow when it is long past', () => {
        expect(plan(at(13), {leave: '15:30'})).toEqual({at: at(15, 30), why: 'chosen'})
        expect(plan(at(13), {leave: '12:45'})).toEqual({at: at(12, 45), why: 'chosen'})
        expect(plan(at(20), {leave: '09:30'})).toEqual({at: at(9, 30, 25), why: 'chosen'})
    })
})

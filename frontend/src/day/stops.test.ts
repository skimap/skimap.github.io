import {describe, expect, it} from 'vitest'
import type {DayStop} from './client'
import {stopRows, stopsLine, stopTime} from './stops'

/** The spaces inside a time do not break. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ')
const day: DayStop[] = [{kind: 'lift', s: 130}, {kind: 'wait', s: 95}, {kind: 'hut', s: 3930, name: 'Alm'}, {kind: 'lift', s: 420},
  {kind: 'toilet', s: 300}, {kind: 'hut', s: 960}, {kind: 'other', s: 700}, {kind: 'wait', s: 85}]

describe('the stops of a day', () => {
  it('says whole minutes, and hours from an hour on', () => {
    expect([20, 95, 3570, 3600, 3930].map(s => plain(stopTime(s, 'en')))).toEqual(['1 min', '2 min', '1 h', '1 h', '1 h 6 min'])
    expect(stopTime(3930, 'hu')).toBe('1\u00a0óra\u00a06\u00a0perc')
  })
  it('has the lifts with the longest wait, each hut, then the rest', () => {
    expect(stopRows(day, 'en').map(r => [r.label, plain(r.value)])).toEqual([['Waiting for lifts', '9 min'], ['Alm', '1 h 6 min'], ['Toilets', '5 min'],
      ['Hut', '16 min'], ['Waiting for others', '3 min'], ['Other stops', '12 min']])
    expect(plain(stopRows(day, 'hu')[0].about!)).toBe('A leghosszabb 7 perc')
    expect(stopRows(day.slice(0, 1), 'en')[0].about).toBeUndefined()
  })
  it('says in one line only what there was', () => {
    expect(plain(stopsLine(day, 'en'))).toBe('Lift queues 9 min · huts 1 h 27 min · waiting for others 3 min')
    expect(plain(stopsLine([{kind: 'other', s: 700}], 'hu'))).toBe('Egyéb 12 perc')
    expect(plain(stopsLine(day.slice(2, 3), 'hu'))).toBe('Hütte 1 óra 6 perc')
  })
})

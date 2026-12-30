import {describe, expect, it} from 'vitest'
import type {DayStop} from './client'
import {stopClock, stopLabel, stopsLine, stopTime, withKind} from './stops'

/** The spaces inside a time do not break. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ')
const day: DayStop[] = [{kind: 'lift', s: 130}, {kind: 'wait', s: 95}, {kind: 'hut', s: 3930, name: 'Alm'}, {kind: 'lift', s: 420},
  {kind: 'toilet', s: 300}, {kind: 'hut', s: 960}, {kind: 'other', s: 700}, {kind: 'wait', s: 85}]

describe('the stops of a day', () => {
  it('says whole minutes, and hours from an hour on', () => {
    expect([20, 95, 3570, 3600, 3930].map(s => plain(stopTime(s, 'en')))).toEqual(['1 min', '2 min', '1 h', '1 h', '1 h 6 min'])
    expect(stopTime(3930, 'hu')).toBe('1\u00a0óra\u00a06\u00a0perc')
  })
  it('calls a hut by its name, and nothing else by the hut near it', () => {
    expect([...day, {kind: 'lift', s: 60, name: 'Alm'} as const].map(s => stopLabel(s, 'en'))).toEqual(['Lift wait', 'Waiting for others', 'Alm', 'Lift wait', 'Toilets', 'Hut', 'Other stop', 'Waiting for others', 'Lift wait'])
  })
  it('tells the time by the clock of the ski area', () => {
    const at = Date.UTC(2026, 11, 20, 10, 42, 30) / 1000
    expect([stopClock(at, 'Europe/Vienna'), stopClock(at, 'Europe/Athens'), stopClock(at - 7200, 'Europe/Vienna')]).toEqual(['11:42', '12:42', '9:42'])
  })
  it('corrects one stop, and takes it back', () => {
    const hut: DayStop = {kind: 'hut', s: 900, name: 'Alm', at: 1000}, lift: DayStop = {kind: 'lift', s: 60, at: 5000}
    const fixed = withKind([hut, lift], 1000, 'lift')
    expect(fixed).toEqual([{...hut, kind: 'lift', was: 'hut'}, lift])
    expect(withKind(fixed, 1000, 'wait')[0]).toEqual({...hut, kind: 'wait', was: 'hut'})
    expect(withKind(fixed, 1000, null)).toEqual([hut, lift])
    expect(withKind(fixed, 1000, 'hut')).toEqual([hut, lift])
    expect(plain(stopsLine(fixed, 'en'))).toBe('Lift queues 16 min')
  })
  it('says in one line only what there was', () => {
    expect(plain(stopsLine(day, 'en'))).toBe('Lift queues 9 min · huts 1 h 27 min · waiting for others 3 min')
    expect(plain(stopsLine([{kind: 'other', s: 700}], 'hu'))).toBe('Egyéb 12 perc')
    expect(plain(stopsLine(day.slice(2, 3), 'hu'))).toBe('Hütte 1 óra 6 perc')
  })
})

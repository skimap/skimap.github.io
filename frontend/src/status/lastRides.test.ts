import {expect, it} from 'vitest'
import {lastRides} from './lastRides'
import type {Hours, ResortStatus} from './status'

const of = (hours: Record<string, Hours>, lifts: Record<string, string[]>): ResortStatus => ({ties: {key: 'k', name: 'K', site: '', lifts, slopes: {}, hours, spots: {}, runs: {}},
    report: {open: 'open', at: '2026-12-29T09:40:00+01:00', lifts: null, slopes: null, l: [], r: [], credit: []}})
const NOW = new Date('2026-12-30T13:00:00+01:00'), IN: [string, string] = ['2026-12-01', '2027-04-01']

it('takes what holds today, the earlier of two, and no hole in the list', () => {
    const a = of({A: [...IN, '08:30', '16:30'], Night: [...IN, '00:00', '00:00'], Over: ['2025-12-01', '2026-04-01', '08:30', '16:00'], NoTie: [...IN, '08:30', '16:00']},
        {A: ['a1', 'a2'], Night: ['n'], Over: ['o']})
    const b = of({A: [...IN, '08:30', '16:15']}, {A: ['a2']})
    expect([...lastRides([a, b], NOW)]).toEqual([['a1', 16.5 * 3600], ['a2', 16.25 * 3600]])
})

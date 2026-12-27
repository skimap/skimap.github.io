import {describe, expect, it} from 'vitest'
import type {CleanResult, Pt} from './clean'
import {nearestResort, onlyResortNear, partsOf, summarize} from './summary'

const pt = (lat: number, lon: number): Pt => [lat, lon, 2000, 0]
const result: CleanResult = {
  season: '2025-26', droppedJumps: 0, leftOut: [],
  parts: [
    {points: [pt(47.2, 12.7), pt(47.19, 12.7)], drop: 300.4, length: 1500},
    {points: [pt(47.19, 12.7), pt(47.18, 12.7)], drop: 250.3, length: 900.6},
  ],
}

describe('summarize', () => {
  it('counts descents, sums the drop, finds the longest', () => {
    expect(summarize(result, 'Kaprun')).toMatchObject({resort: 'Kaprun', descents: 2, totalDrop: 551, longest: 1500})
  })
  it('has no resort when none is given and survives no parts', () => {
    expect(summarize({...result, parts: []}, null)).toEqual({resort: null, descents: 0, totalDrop: 0, longest: 0, steepest: 0})
  })
})

/** A run straight down a meridian: [metres, drop] stretches in steps of 10 m. */
function run(...stretches: [number, number][]): Pt[] {
  const out: Pt[] = [[47.2, 12.7, 2000, 0]]
  for (const [length, drop] of stretches) for (let i = 0; i < length / 10; i++) {
    const [lat, lon, ele, t] = out[out.length - 1]
    out.push([lat - 10 / (6371000 * Math.PI / 180), lon, ele - drop / (length / 10), t + 1])
  }
  return out
}
const steepest = (...runs: Pt[][]) => summarize({parts: partsOf(runs)}, null).steepest

describe('the steepest 200 m', () => {
  it('finds the steep part of a long, flat run', () => {
    expect(steepest(run([800, 80], [210, 105], [800, 80]))).toBe(50)
  })
  it('evens out a step in the heights', () => {
    expect(steepest(run([500, 50], [10, 20], [500, 50]))).toBeLessThan(21)
  })
  it('takes the steepest of all the runs, and a shorter run whole', () => {
    expect(steepest(run([500, 50]), run([160, 48]))).toBe(30)
  })
  it('leaves out what is steeper than 45 degrees: a mistake in the heights', () => {
    expect(steepest(run([400, 80], [210, 400], [400, 80]))).toBeLessThanOrEqual(100)
  })
})

describe('partsOf', () => {
  it('gives the points of the server their drop and length, and drops a lone point', () => {
    const [p, ...more] = partsOf([run([500, 120]), [[47, 12, 1000, 0]]])
    expect(more).toEqual([])
    expect(p.drop).toBeCloseTo(120)
    expect(p.length).toBeCloseTo(500, 0)
  })
})

describe('nearestResort', () => {
  const resorts: Record<string, [number, number]> = {Kaprun: [47.2, 12.75], Far: [48.5, 14], Near: [47.21, 12.7]}
  it('picks the nearest within 15 km', () => {
    expect(nearestResort(result, resorts)).toBe('Near')
  })
  it('gives none when all are farther than 15 km', () => {
    expect(nearestResort(result, {Far: [48.5, 14]})).toBeNull()
  })
})

describe('onlyResortNear', () => {
  it('names an area nobody has recorded yet, when it is the only one within 4 km', () => {
    expect(onlyResortNear(result, [['Hochkar', 47.21, 12.7], ['Hochkar', 47.2, 12.72], ['Far', 47.25, 12.7]])).toBe('Hochkar')
  })
  it('gives none when two names are near, or none is: a wrong name is worse than no name', () => {
    expect(onlyResortNear(result, [['One', 47.21, 12.7], ['Two', 47.2, 12.72]])).toBeNull()
    expect(onlyResortNear(result, [['Far', 47.25, 12.7]])).toBeNull()
    expect(onlyResortNear({...result, parts: []}, [['One', 47.2, 12.7]])).toBeNull()
  })
})

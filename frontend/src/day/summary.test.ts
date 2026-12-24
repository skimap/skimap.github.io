import {describe, expect, it} from 'vitest'
import type {CleanResult, Pt} from './clean'
import {nearestResort, onlyResortNear, summarize} from './summary'

const pt = (lat: number, lon: number): Pt => [lat, lon, 2000, 0]
const result: CleanResult = {
  season: '2025-26', droppedJumps: 0, leftOut: [],
  parts: [
    {points: [pt(47.2, 12.7), pt(47.19, 12.7)], drop: 300.4, length: 1500},
    {points: [pt(47.19, 12.7), pt(47.18, 12.7)], drop: 250.3, length: 900.6},
  ],
}

describe('summarize', () => {
  it('counts descents, sums the drop, finds the longest and the steepest average', () => {
    expect(summarize(result, 'Kaprun')).toEqual({resort: 'Kaprun', descents: 2, totalDrop: 551, longest: 1500, steepestAvg: 28})
  })
  it('has no resort when none is given and survives no parts', () => {
    expect(summarize({...result, parts: []}, null)).toEqual({resort: null, descents: 0, totalDrop: 0, longest: 0, steepestAvg: 0})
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

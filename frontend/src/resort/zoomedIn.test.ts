import {describe, expect, it} from 'vitest'
import type {Resort, ResortRun} from './resorts'
import {candidates, FAR_ZOOM, isAt, zoomedInto, zoomFor} from './zoomedIn'

type At = [number, number]
const area = (name: string, ...points: At[]) => ({area: name, points})
// 0.01° of longitude is about 0.75 km here, 0.01° of latitude 1.1 km
const small = area('small', [12, 47], [12.01, 47.01])
const wide = area('wide', [13, 47], [13.1, 47.02], [13.2, 47])
const beside = area('beside', [13.23, 47], [13.26, 47])
const all = [small, wide, beside]
const at = (zoom: number, center: At) => ({zoom, center})

describe('zoomFor', () => {
    it('is the zoom at which a wide area fills most of a phone, and a fixed one for a small area', () => {
        expect(zoomFor(small.points)).toBe(12)
        expect(zoomFor([[12, 47]])).toBe(12)
        const z = zoomFor(wide.points)
        expect(z).toBeGreaterThan(FAR_ZOOM)
        expect(z).toBeLessThan(10.5)
        expect(375 * 360 / (512 * 2 ** z) * 0.8).toBeCloseTo(0.2)
    })
    it('never counts the view of a whole region', () => {
        expect(zoomFor([[12, 47], [15, 47]])).toBe(FAR_ZOOM)
    })
})

describe('zoomedInto', () => {
    it('is an area once the map is close enough to it', () => {
        expect(zoomedInto(all, at(12, [12, 47]))).toBe('small')
        expect(zoomedInto(all, at(11.9, [12, 47]))).toBeNull()
        expect(zoomedInto(all, at(16, [12, 47]))).toBe('small')
        expect(zoomedInto(all, at(10.5, [13.1, 47]))).toBe('wide')
    })
    it('is the one with the nearest run where two are side by side', () => {
        expect(zoomedInto(all, at(13, [13.21, 47]))).toBe('wide')
        expect(zoomedInto(all, at(13, [13.22, 47]))).toBe('beside')
    })
    it('is none away from every run; the further out, the more room the middle of the map has', () => {
        expect(zoomedInto(all, at(13, [12, 47.05]))).toBeNull()
        expect(zoomedInto(all, at(10.5, [13.1, 47.045]))).toBe('wide')
        expect(zoomedInto(all, at(13, [13.1, 47.045]))).toBeNull()
        expect(zoomedInto([], at(13, [12, 47]))).toBeNull()
    })
    it('keeps the area that is shown a little longer', () => {
        expect(zoomedInto(all, at(11.7, [12, 47]), 'small')).toBe('small')
        expect(zoomedInto(all, at(11.5, [12, 47]), 'small')).toBeNull()
        expect(zoomedInto(all, at(13, [12, 46.976]))).toBeNull()
        expect(zoomedInto(all, at(13, [12, 46.976]), 'small')).toBe('small')
        expect(zoomedInto(all, at(13, [13.22, 47]), 'wide')).toBe('beside')
    })
})

describe('isAt', () => {
    it('says whether the middle of the map is at an area', () => {
        expect(isAt(small.points, at(13, [12, 47.015]))).toBe(true)
        expect(isAt(small.points, at(13, [12, 47.05]))).toBe(false)
    })
})

describe('candidates', () => {
    const run = (c: At) => ({name: 'x', c}) as ResortRun
    it('are the areas with their recorded and their missing runs, without the lift passes', () => {
        const a = {name: 'A', runs: [run([1, 2])], missing: [{name: 'm', signed: null, c: [3, 4]}]} as unknown as Resort
        const pass = {name: 'P', runs: [run([1, 2])], pass: true} as unknown as Resort
        expect(candidates([a, pass])).toEqual([{area: a, points: [[1, 2], [3, 4]]}])
    })
})

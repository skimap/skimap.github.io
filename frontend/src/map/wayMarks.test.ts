import {describe, expect, it, vi} from 'vitest'
import type {RouteOk} from '../route/follow'
import {markPlace} from './wayMarks'

vi.mock('maplibre-gl', () => ({default: {}}))

const M = 1 / 111195
const way = (...pts: [number, number][]): RouteOk => ({ok: true, total: 60, lifts: 0, steepest: null, steepestEst: false, steps: [{
    kind: 'ski', name: null, time: 60, grade: 20, coords: pts.map(([x, y]) => [x * M, y * M]), startOffset: 0, est: false, run: -1, runGrade: null,
}]})
const at = (p: [number, number] | null) => p && p.map(v => Math.round(v / M / 50) * 50)

describe('markPlace', () => {
    const straight = way([0, 0], [3000, 0])
    it('is the middle of the stretch that the other way does not share', () => {
        const [x, y] = at(markPlace(way([0, 0], [1000, 0], [1000, 1000], [2000, 1000], [2000, 0], [3000, 0]), [straight]))!
        expect(x).toBeGreaterThan(1300)
        expect(x).toBeLessThan(1700)
        expect(y).toBe(1000)
    })
    it('takes the longest of several, and the middle of the way when there is none', () => {
        const [x] = at(markPlace(way([0, 0], [0, 200], [300, 200], [300, 0], [1000, 0], [1000, 900], [2500, 900], [2500, 0]), [straight]))!
        expect(x).toBeGreaterThan(1000)
        expect(at(markPlace(straight, [straight]))).toEqual([1500, 0])
    })
    it('has no place for a way without steps', () => {
        expect(markPlace({...straight, steps: []}, [])).toBeNull()
    })
})

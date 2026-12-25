import {describe, expect, it} from 'vitest'
import {parseRoutes} from './graph'
import {findPlaces} from './places'

const g = parseRoutes({format: 2, ids: [], nodes: [[12, 47], [12, 47.02], [12.01, 47.01], [13, 48], [13, 48.02]],
    runs: [['Schüttlift', null, 1], ['Schönleiten', 0], ['Schüttlift', null]],
    edges: [[0, 1, 0, 100, null, 0, 0, -1], [1, 2, 1, 50, 20, 0, 1, -1], [2, 0, 1, 50, 20, 0, 1, -1], [3, 4, 0, 100, null, 0, 2, -1]], geoms: []})

describe('findPlaces', () => {
    it('finds both ends of a lift, the nearest first, without accents', () => {
        expect(findPlaces(g, 'schutt', [47, 12]).map(p => [p.kind, p.at])).toEqual([
            ['liftBottom', [47, 12]], ['liftTop', [47.02, 12]], ['liftBottom', [48, 13]], ['liftTop', [48.02, 13]]])
    })
    it('gives a run by its top only', () => {
        expect(findPlaces(g, 'Schön', [47, 12]).map(p => [p.kind, p.at])).toEqual([['runTop', [47.02, 12]]])
    })
    it('finds nothing for nothing', () => {
        expect(findPlaces(g, ' ', [47, 12])).toEqual([])
        expect(findPlaces(g, 'xyz', [47, 12])).toEqual([])
    })
})

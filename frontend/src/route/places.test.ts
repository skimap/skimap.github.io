import {describe, expect, it} from 'vitest'
import {parseRoutes} from './graph'
import {findAvoidable, findPlaces} from './places'
import {g as net} from './testNet'
import {closedBy} from './ways'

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

describe('huts among the places', () => {
    const none = {...parseRoutes({format: 2, ids: [], nodes: [[12, 47], [12, 47.02]], runs: [['Almbahn', null]], edges: [[0, 1, 0, 100, null, 0, 0, -1]], geoms: []})}
    const alm = {name: 'Almstube', kind: 'r' as const, at: [47.01, 12] as [number, number]}
    it('are found by name beside the runs and lifts', () => {
        expect(findPlaces(none, 'alm', [47, 12], 6, [alm]).map(p => p.kind)).toEqual(['liftBottom', 'r', 'liftTop'])
        expect(findPlaces(none, 'stube', [47, 12], 6, [alm])[0]).toMatchObject({name: 'Almstube', at: [47.01, 12]})
    })
    it('are not looked for far away', () => expect(findPlaces(none, 'almstube', [46.5, 12], 6, [alm])).toEqual([]))
})

describe('findAvoidable', () => {
    it('finds a slope and a lift once each, as a whole', () => {
        const [mid] = findAvoidable(net, 'mid', [47, 12])
        expect(mid).toMatchObject({name: 'Mid', kind: 'run'})
        expect(findAvoidable(net, 'mid', [47, 12])).toHaveLength(1)
        expect(findAvoidable(net, 'lift', [47, 12]).map(p => p.kind)).toEqual(['lift'])
    })
    it('gives a place that closes just that slope or lift', () => {
        const [mid] = findAvoidable(net, 'mid', [47, 12]), [lift] = findAvoidable(net, 'lift', [47, 12])
        expect(closedBy(net, mid)).toEqual([0, 1])
        expect(closedBy(net, lift)).toEqual([7])
    })
    it('finds nothing for nothing', () => {
        expect(findAvoidable(net, ' ', [47, 12])).toEqual([])
        expect(findAvoidable(net, 'zzz', [47, 12])).toEqual([])
    })
})

import {describe, expect, it} from 'vitest'
import type {LatLon} from './graph'
import {g, ll} from './testNet'
import {addAvoided, addStop, dropDone, removeStop, reverseStops, setPause, swapStops, type Places} from './usePlaces'

const a: LatLon = [1, 1], b: LatLon = [2, 2], c: LatLon = [3, 3]
const EMPTY: Places = {stops: [], pauses: [], avoided: [], done: 0}

describe('stops', () => {
    it('go to the end of the list, five at most', () => {
        const p = addStop({...EMPTY, stops: [a]}, b)
        expect(p).toMatchObject({stops: [a, b]})
        expect(addStop({...EMPTY, stops: [a, b, c, a, b]}, c)).toBe('route.fullStops')
    })
    it('change places, and not past an end', () => {
        const p = {...EMPTY, stops: [a, b, c]}
        expect(swapStops(p, 1).stops).toEqual([a, c, b])
        expect(swapStops(p, 2).stops).toEqual([a, b, c])
        expect(swapStops(p, -1).stops).toEqual([a, b, c])
    })
    it('one that is taken off while following keeps the count of those behind right', () => {
        expect(removeStop({...EMPTY, stops: [a, b, c], done: 1}, 0)).toMatchObject({stops: [b, c], done: 0})
        expect(removeStop({...EMPTY, stops: [a, b, c], done: 1}, 2)).toMatchObject({stops: [a, b], done: 1})
    })
})

describe('breaks', () => {
    const p: Places = {...EMPTY, stops: [a, b, c], pauses: [0, 45, 15]}
    it('stay with their stop when the list changes', () => {
        expect(swapStops(p, 0)).toMatchObject({stops: [b, a, c], pauses: [45, 0, 15]})
        expect(removeStop(p, 0)).toMatchObject({stops: [b, c], pauses: [45, 15]})
        expect(reverseStops(p)).toMatchObject({stops: [c, b, a], pauses: [15, 45, 0]})
        expect(dropDone({...p, done: 2})).toMatchObject({stops: [c], pauses: [15], done: 0})
        expect(addStop({...EMPTY, stops: [b], pauses: [45]}, a)).toMatchObject({stops: [b, a], pauses: [45, 0]})
    })
    it('are set one at a time, and the stops stay the same list', () => {
        const q = setPause(p, 0, 60)
        expect(q.pauses).toEqual([60, 45, 15])
        expect(q.stops).toBe(p.stops)
    })
})

describe('avoided places', () => {
    it('take the nearest slope or lift under the tap', () => {
        expect(addAvoided(EMPTY, g, ll(-1500, 1500))).toMatchObject({avoided: [{kind: 'slope'}]})
        expect(addAvoided(EMPTY, g, ll(-4000, 4000))).toBe('route.nothingHere')
    })
    it('of a card that is a slope never close the lift beside it', () => {
        expect(addAvoided(EMPTY, g, ll(20, 1500), 'slope')).toMatchObject({avoided: [{kind: 'slope'}]})
    })
    it('are not listed twice, and five at most', () => {
        const once = addAvoided(EMPTY, g, ll(-1500, 1500)) as Places
        expect(addAvoided(once, g, ll(-1500, 1510))).toBe(once)
        expect(addAvoided({...once, avoided: Array(5).fill(once.avoided[0])}, g, ll(1500, 1500))).toBe('route.fullAvoid')
    })
})

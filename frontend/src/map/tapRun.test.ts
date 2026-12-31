import {describe, expect, it} from 'vitest'
import {runUnder, runAt, type Asked} from './tapRun'

const est = {id: 'e', name: null, diff: null, avg: 20, max: 30, len: 100, drop: 20}
/** A map with things at given distances (px) to the right of the tap at 100, 100. */
const map = (things: {layer: string; at: number; properties: Record<string, unknown>}[], without: string[] = []) => ({
    getLayer: (id: string) => without.includes(id) ? undefined : {id},
    queryRenderedFeatures: ([[x0], [x1]]: Asked, {layers}: {layers: string[]}) =>
        things.filter(t => layers.includes(t.layer) && 100 + t.at >= x0 && 100 + t.at <= x1),
})
const tap = {x: 100, y: 100}
const descent = (at: number, d = 7) => ({layer: 'descents-hit', at, properties: {d}})
const segment = (at: number) => ({layer: 'segments-hit', at, properties: {id: 's'}})
const estimate = (at: number) => ({layer: 'eu-runs-hit', at, properties: est})

it('takes what is under the finger, the measured ones first', () => {
    expect(runAt(map([estimate(0), descent(0), segment(0)]), tap)).toEqual({segment: 's'})
    expect(runAt(map([estimate(0), descent(0)]), tap)).toEqual({descent: 7})
    expect(runAt(map([estimate(0)]), tap)).toMatchObject({estimate: {id: 'e'}})
})
it('takes the nearest one beside the finger when nothing is under it', () => {
    expect(runAt(map([descent(11, 1), descent(6, 2)]), tap)).toEqual({descent: 2})
    expect(runAt(map([segment(11), estimate(3)]), tap)).toMatchObject({estimate: {id: 'e'}})
})
it('leaves what is under the finger alone for something better beside it', () => {
    expect(runAt(map([estimate(0), segment(3)]), tap)).toMatchObject({estimate: {id: 'e'}})
})
it('finds nothing on an empty hillside', () => {
    expect(runAt(map([descent(20)]), tap)).toBeNull()
})
it('works on a map without sections or official runs', () => {
    expect(runAt(map([descent(0)], ['segments-hit', 'eu-runs-hit', 'eu-covered-hit']), tap)).toEqual({descent: 7})
})

const HERE: [number, number] = [47, 12]
const lift = (layer: 'lift-lines' | 'lift-names', at: number) => ({layer, at, properties: {id: 'l', name: 'Bahn'}, geometry: {type: 'LineString', coordinates: [[12, 47], [12, 47.01]]}})
it('opens a lift by its name before anything, and by its line only where no slope is', () => {
    expect(runAt(map([segment(0), lift('lift-names', 0)]), tap, HERE)).toMatchObject({lift: {id: 'l'}})
    expect(runAt(map([segment(0), lift('lift-lines', 0)]), tap, HERE)).toEqual({segment: 's'})
    // where an official run crosses it, and where one runs beside it
    const run = (at: number) => [estimate(0), {layer: 'eu-pieces', at, properties: {}}]
    expect(runAt(map([...run(3), lift('lift-lines', 0)]), tap, HERE)).toMatchObject({estimate: {id: 'e'}})
    expect(runAt(map([...run(8), lift('lift-lines', 0)]), tap, HERE)).toMatchObject({lift: {id: 'l'}})
    expect(runAt(map([estimate(4), lift('lift-lines', 12)]), tap, HERE)).toMatchObject({estimate: {id: 'e'}})
})
it('opens the lift and not one of the recorded tracks around it, when the finger is on it', () => {
    expect(runAt(map([descent(0), lift('lift-lines', 5)]), tap, HERE)).toMatchObject({lift: {id: 'l'}})
    expect(runAt(map([descent(0), lift('lift-lines', 9)]), tap, HERE)).toEqual({descent: 7})
})
it('knows no lifts where they have no card', () => {
    expect(runAt(map([lift('lift-names', 0), lift('lift-lines', 0)]), tap)).toBeNull()
})

describe('runUnder', () => {
    const named = (name: string, id: string) => ({layer: 'eu-covered-hit', at: 0, properties: {...est, id, name, seg: id}})
    it('takes the run of the same name where slopes meet, with or without its number', () => {
        const m = map([segment(0), named('Nordkarpiste', 'n'), named('Sonnenkarpiste 1', 's')])
        for (const name of ['8a · Sonnenkarpiste 1', 'Sonnenkarpiste 1']) expect(runUnder(m, tap, name)).toMatchObject({estimate: {seg: 's'}})
    })
    it('leaves the section of the other slope to that one', () => {
        const end = {...named('Sonnenkarpiste 1', 's'), properties: {...est, id: 's', name: 'Sonnenkarpiste 1', seg: 'n'}}
        expect(runUnder(map([named('Nordkarpiste', 'n'), end, named('Sonnenkarpiste 1', 's')]), tap, 'Sonnenkarpiste 1')).toMatchObject({estimate: {seg: 's'}})
        expect(runUnder(map([named('Nordkarpiste', 'n'), end]), tap, 'Sonnenkarpiste 1')).toMatchObject({estimate: {id: 's', seg: 'n'}})
    })
    it('takes what is there for a run without a name, or when none has it', () => {
        const m = map([segment(0), named('Nordkarpiste', 'n')])
        for (const name of [null, '4 · Elsewhere']) expect(runUnder(m, tap, name)).toEqual({segment: 's'})
    })
})

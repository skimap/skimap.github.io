import {expect, it} from 'vitest'
import {liftNamed, overLift, pickLift} from './lifts'
import {liftAt, type Asked} from './tapRun'

const line = {type: 'LineString', coordinates: [[12, 47], [12.02, 47]]}
const lift = (properties = {}, geometry: unknown = line) => ({properties: {id: 'l1', name: 'Gipfelbahn', kind: 'lift', ...properties}, geometry})

it('takes the place on the lift that is nearest to the tap', () => {
    expect(pickLift([lift()], [47.001, 12.01])).toEqual({id: 'l1', name: 'Gipfelbahn', at: [47, 12.01]})
    // past its end: the station
    expect(pickLift([lift()], [47.001, 12.05])!.at).toEqual([47, 12.02])
})
it('finds it on a line that the tiles cut into parts', () => {
    const parts = {type: 'MultiLineString', coordinates: [[[12, 47], [12.01, 47]], [[12.015, 47], [12.02, 47]]]}
    expect(pickLift([lift({}, parts)], [47.001, 12.016])!.at[1]).toBeCloseTo(12.016)
})
it('leaves out what has no name, no id or no line', () => {
    expect(pickLift([lift({name: ''}), lift({id: undefined}), lift({}, null), lift({}, {type: 'Point', coordinates: [12, 47]})], [47, 12])).toBeNull()
})

it('takes the nearer of two', () => {
    const other = {type: 'LineString', coordinates: [[12, 47.0005], [12.02, 47.0005]]}
    expect(pickLift([lift(), lift({id: 'l2'}, other)], [47.001, 12.01])!.id).toBe('l2')
})

const map = (at: Record<string, number>, without: string[] = []) => ({
    getLayer: (id: string) => without.includes(id) ? undefined : {id},
    queryRenderedFeatures: ([[x0], [x1]]: Asked, {layers}: {layers: string[]}) => layers.filter(l => l in at && 100 + at[l] >= x0 && 100 + at[l] <= x1).map(() => lift()),
})
const tap = {x: 100, y: 100}
it('is hit by its name right under the finger, and by its line some px beside it', () => {
    expect(liftNamed(map({'lift-names': 0}), tap, [47, 12])).toMatchObject({id: 'l1'})
    expect(liftNamed(map({'lift-names': 5, 'lift-lines': 0}), tap, [47, 12])).toBeNull()
    expect(liftAt(map({'lift-lines': 17}), tap, [47, 12])).toMatchObject({id: 'l1'})
    expect([overLift(map({'lift-lines': 7}), tap), overLift(map({'lift-lines': 9}), tap)]).toEqual([true, false])
    expect(liftAt(map({'lift-lines': 20}), tap, [47, 12])).toBeNull()
})
it('is nothing on a map without lifts', () => {
    expect(liftNamed(map({}, ['lift-names', 'lift-lines']), tap, [47, 12])).toBeNull()
    expect(liftAt(map({}, ['lift-names', 'lift-lines']), tap, [47, 12])).toBeNull()
})

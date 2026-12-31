import {expect, it} from 'vitest'
import {areaAt, type AreaMap} from './tapArea'

/** A map with things at given distances (px) to the right of the tap at 100, 100. A circle is hit up to its edge. */
const map = (things: {layer: string; at: number; radius?: number}[]): AreaMap => ({
    queryRenderedFeatures: ([[x0], [x1]], {layers}) => things.filter(t => layers.includes(t.layer) && 100 + t.at + (t.radius ?? 0) >= x0 && 100 + t.at - (t.radius ?? 0) <= x1)
        .map(t => ({layer: {id: t.layer}, properties: {at: t.at}, geometry: {type: 'Point' as const, coordinates: [t.at, 0]}})),
    project: ([lon]) => ({x: 100 + lon, y: 100}),
})
const tap = {x: 100, y: 100}
const point = (at: number) => ({layer: 'ski-areas-points', at, radius: 11})
const group = (at: number) => ({layer: 'ski-areas-clusters', at, radius: 20})
const found = (things: Parameters<typeof map>[0]) => areaAt(map(things), tap)?.properties?.at

it('takes the circle under the finger, and one just beside it', () => {
    expect(found([point(5)])).toBe(5)
    expect(found([point(20)])).toBe(20)
    expect(found([group(28)])).toBe(28)
})
it('leaves a circle alone that is further away', () => {
    expect(found([point(26)])).toBeUndefined()
})
it('takes the nearest of two circles', () => {
    expect(found([point(20), point(-14)])).toBe(-14)
    expect(found([group(25), point(12)])).toBe(12)
})
it('takes a name only right under the finger, and before a circle beside it', () => {
    expect(found([{layer: 'resort-names', at: 0}, point(18)])).toBe(0)
    expect(found([{layer: 'ski-areas-names', at: 6}])).toBeUndefined()
})

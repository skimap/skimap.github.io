import {expect, it} from 'vitest'
import {areaAt, type AreaMap, groupPadding, groupZoom, TRACKS_FROM} from './tapArea'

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
it('brings a group as near as its areas fit, but not past the zoom where the circles go', () => {
    expect(groupZoom(9.2)).toBe(9.2)
    expect(groupZoom(14.5)).toBe(TRACKS_FROM)
})
it('keeps the areas of a group clear of the route window, and never leaves them without room', () => {
    const page = (boxes: Record<string, Partial<DOMRect>>) => ({querySelector: (s: string) => boxes[s] && {getBoundingClientRect: () => boxes[s]}}) as unknown as Document
    expect(groupPadding({clientWidth: 375, clientHeight: 667}, page({}))).toEqual({top: 90, bottom: 100, left: 40, right: 40})
    expect(groupPadding({clientWidth: 375, clientHeight: 667}, page({'[data-testid="route-card"]': {bottom: 200}})).top).toBe(230)
    expect(groupPadding({clientWidth: 1280, clientHeight: 800}, page({'aside[role="dialog"]': {right: 420}})).left).toBe(450)
    expect(groupPadding({clientWidth: 375, clientHeight: 200}, page({}))).toMatchObject({top: 90, bottom: 40})
})

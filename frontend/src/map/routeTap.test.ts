import {expect, it} from 'vitest'
import {routePoint} from './routeTap'

/** A map with one slope along 11° east. */
const map = (zoom: number, layer = 'descents-hit') => ({
    getZoom: () => zoom,
    getLayer: (id: string) => id === layer || undefined,
    queryRenderedFeatures: () => [{properties: {}, geometry: {type: 'LineString', coordinates: [[11, 46], [11, 47]]}}],
})
const tap = {x: 100, y: 100}

it('puts a tap beside a small slope on the slope', () => {
    const [lat, lon] = routePoint(map(10), tap, [46.5, 11.01])!
    expect(lat).toBeCloseTo(46.5)
    expect(lon).toBeCloseTo(11)
})
it('finds a run nobody recorded, and a lift', () => {
    for (const layer of ['eu-runs-hit', 'lift-lines']) expect(routePoint(map(11, layer), tap, [46.5, 11.01])![1]).toBeCloseTo(11)
})
it('takes the tapped place where the slopes are large', () => {
    expect(routePoint(map(12), tap, [46.5, 11.01])).toEqual([46.5, 11.01])
})
it('takes nothing beside every small slope, nor where the map is too far out for one', () => {
    expect(routePoint({...map(10), queryRenderedFeatures: () => []}, tap, [46.5, 11.01])).toBeNull()
    expect(routePoint(map(10, 'huts'), tap, [46.5, 11.01])).toBeNull()
    expect(routePoint(map(9), tap, [46.5, 11.01])).toBeNull()
})

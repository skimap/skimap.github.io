import {expect, it, vi} from 'vitest'
import {linesUnder} from './useSegmentLines'

const stretch = (id: string, from: number, to: number) => ({properties: {id, seg: 's'}, geometry: {type: 'LineString', coordinates: [[11, from], [11, to]]}})
const map = (features: unknown[], source: unknown = {}) => ({getSource: () => source, querySourceFeatures: vi.fn(() => features)}) as never

it('is the run that the section mostly lies on', () => {
    expect(linesUnder(map([stretch('a', 47, 47.001), stretch('a', 47.001, 47.002), stretch('b', 47.002, 47.0025)]), 's')).toEqual(['a'])
})
it('is none where two runs share it', () => expect(linesUnder(map([stretch('a', 47, 47.001), stretch('b', 47.001, 47.002)]), 's')).toEqual([]))
it('is not known yet without the tiles', () => {
    expect(linesUnder(map([]), 's')).toBeUndefined()
    expect(linesUnder(map([stretch('a', 47, 48)], undefined), 's')).toEqual(['a'])
    expect(linesUnder({getSource: () => undefined, querySourceFeatures: vi.fn()} as never, 's')).toBeUndefined()
})

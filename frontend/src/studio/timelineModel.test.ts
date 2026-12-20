import {expect, it} from 'vitest'
import {classes, focusFeatures, removedRanges, trackFocusCollection} from './timelineModel'

// [lat, lon, ele]: points 10 m apart going north; `rise` metres of elevation per step.
const M = 1 / 111195
const track = (rises: number[]) => {
  let ele = 1000
  return [[47, 16, ele], ...rises.map((r, i) => [47 + (i + 1) * 10 * M, 16, (ele += r)])]
}
it('classes: steep, then flat, then climbing', () => {
  const pts = track([...Array(12).fill(-3.8), ...Array(12).fill(-0.2), ...Array(12).fill(1)])
  const c = classes(pts)
  expect(c).toHaveLength(pts.length)
  expect(c[6]).toBe(5)        // 38 % is in the 35-40 % class
})
it('classes: climbing is 8 and an elevation glitch keeps the previous class', () => {
  const pts = track([...Array(10).fill(-0.9), 500, ...Array(10).fill(-0.9)])
  const c = classes(pts)
  expect(c[0]).toBe(0)
  const up = classes(track(Array(20).fill(1)))
  expect(up.every(x => x === 8)).toBe(true)
  expect(c.every(x => x === 0 || x === 8)).toBe(true)
})
it('classes: each limit of the legend', () => {
  const at = (pct: number) => classes(track(Array(12).fill(-pct / 10)))[6]
  expect([5, 15, 22, 28, 32, 38, 45, 60].map(at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
})
it('focusFeatures: one line per run of equal class, joined at the boundary, with removed marked', () => {
  const pts = track([...Array(10).fill(-0.9), ...Array(10).fill(1)])
  const fc = focusFeatures(pts, [[15, 20]])
  const props = fc.features.map(f => f.properties)
  expect(props[0]).toEqual({c: 0, removed: false})
  expect(props.some(p => p?.c === 8 && p.removed === false)).toBe(true)
  expect(props.some(p => p?.c === 8 && p.removed === true)).toBe(true)
  const lines = fc.features.map(f => (f.geometry as {coordinates: number[][]}).coordinates)
  expect(lines[0][lines[0].length - 1]).toEqual(lines[1][0])
  expect(lines[0][0]).toEqual([16, 47])
})
it('classes: a run under 40 m is merged into its neighbour', () => {
  // a first step down of 30 % makes the first 30 m class 1 (10-18 %); the slope after it is 8 % (class 0)
  const c = classes(track([-3, ...Array(25).fill(-0.8)]))
  expect(c.every(x => x === 0)).toBe(true)
  // a 60 m run is kept
  const d = classes(track([-0.8, ...Array(15).fill(-0.8), -2.2, ...Array(15).fill(-0.8)]))
  expect(d.some(x => x === 1)).toBe(true)
})
it('removedRanges: a trimmed start and a cut in the middle, per piece', () => {
  const a = track(Array(9).fill(-1)), b = track(Array(4).fill(-1))   // 10 and 5 points, flat indices 0..9 and 10..14
  expect(removedRanges([a, b], {keep: [2, 13], cuts: [[5, 6]]})).toEqual([[[0, 1], [5, 6]], [[4, 4]]])
  expect(removedRanges([a], null)).toEqual([[]])
})
it('trackFocusCollection: pieces stay apart, removed parts are marked, every feature has a class', () => {
  const a = track(Array(9).fill(-0.9))
  const fc = trackFocusCollection([a, a], {keep: [0, 18], cuts: [[3, 5]]}, 'T')
  expect(fc.features.every(f => typeof f.properties?.c === 'number' && f.properties.id === 'T')).toBe(true)
  expect(fc.features.some(f => f.properties?.removed === true)).toBe(true)
  expect(fc.features.some(f => f.properties?.removed === false)).toBe(true)
})

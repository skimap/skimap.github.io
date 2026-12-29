import {expect, it} from 'vitest'
import {
  classes, cutJumpDraft, dragHandle, focusFeatures, hasTimes, indexToX, jumps, liveJumps, nearJump, removedFlat, nextJump, scrubLabel, removedRanges, speeds, trackFocusCollection, xToIndex,
} from './timelineModel'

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

// [lat, lon, ele, t]: one step per second, `step` metres north each.
const timed = (steps: number[]) => {
  let lat = 47, t = 1000
  return [[lat, 16, 1000, t], ...steps.map(m => [lat += m * M, 16, 1000, t += 1])]
}
it('speeds: m/s per point, the first one takes the second step', () => {
  const v = speeds(timed([10, 20, 5]))
  expect(v).toHaveLength(4)
  expect(v.map(x => Math.round(x))).toEqual([10, 10, 20, 5])
})
it('speeds: with no times, metres per index step, and hasTimes says so', () => {
  const pts = track([0, 0, 0])
  expect(hasTimes(pts)).toBe(false)
  expect(speeds(pts).map(x => Math.round(x))).toEqual([10, 10, 10, 10])
  expect(hasTimes(timed([5, 5]))).toBe(true)
})
it('jumps: a 300 m hop in one second is found, 55 m/s is not', () => {
  expect(jumps(timed([10, 10, 300, 10]))).toEqual([{from: 2, to: 3}])
  expect(jumps(timed([10, 54, 10]))).toEqual([])
  expect(jumps(timed([56, 10]))).toEqual([{from: 0, to: 1}])
})
it('jumps: a step with no time step never counts, and neither do untimed tracks', () => {
  const pts = timed([10, 300, 10]); pts[2][3] = pts[1][3]
  expect(jumps(pts)).toEqual([])
  expect(jumps(track([0, 0, 500]))).toEqual([])
})
it('jumps: the joint between two pieces is not a jump', () => {
  expect(jumps(timed([10, 300, 10]), [2])).toEqual([])
  expect(jumps(timed([10, 10, 300, 10]), [2])).toEqual([{from: 2, to: 3}])
})
it('xToIndex and indexToX round-trip and clamp', () => {
  for (const i of [0, 1, 17, 99]) expect(xToIndex(indexToX(i, 500, 100), 500, 100)).toBe(i)
  expect(indexToX(0, 500, 100)).toBe(0); expect(indexToX(99, 500, 100)).toBe(500)
  expect(xToIndex(-30, 500, 100)).toBe(0); expect(xToIndex(900, 500, 100)).toBe(99)
  expect(indexToX(0, 500, 1)).toBe(0); expect(xToIndex(10, 500, 1)).toBe(0)
})
it('dragHandle: stays inside the track and the handles keep their order', () => {
  const d = {start: 5, end: 50, cutFrom: 20, cutTo: 30}
  expect(dragHandle(d, 'start', -9, 100).start).toBe(0)
  expect(dragHandle(d, 'start', 80, 100).start).toBe(49)
  expect(dragHandle(d, 'end', 500, 100).end).toBe(99)
  expect(dragHandle(d, 'end', 2, 100).end).toBe(6)
  expect(dragHandle(d, 'cutFrom', 2, 100).cutFrom).toBe(5)
  expect(dragHandle(d, 'cutFrom', 45, 100).cutFrom).toBe(30)
  expect(dragHandle(d, 'cutTo', 70, 100).cutTo).toBe(50)
  expect(dragHandle(d, 'cutTo', 10, 100).cutTo).toBe(20)
})
it('cutJumpDraft: the cut runs over the points of the jump', () => {
  const d = {start: 0, end: 99, cutFrom: 3, cutTo: 3}
  expect(cutJumpDraft(d, {from: 40, to: 41})).toEqual({start: 0, end: 99, cutFrom: 40, cutTo: 41})
})
it('cutJumpDraft: clamps to the trim, and leaves the draft alone for a jump outside it', () => {
  const d = {start: 41, end: 60, cutFrom: 45, cutTo: 50}
  expect(cutJumpDraft(d, {from: 40, to: 41})).toEqual({...d, cutFrom: 41, cutTo: 41})
  expect(cutJumpDraft({...d, end: 40, start: 0}, {from: 40, to: 41})).toEqual({...d, start: 0, end: 40, cutFrom: 40, cutTo: 40})
  expect(cutJumpDraft(d, {from: 10, to: 11})).toEqual(d)
})
it('nextJump: steps on from the scrub position when there is one', () => {
  const j = [{from: 10, to: 11}, {from: 50, to: 51}, {from: 80, to: 81}]
  expect(nextJump(j, 0, 60)).toBe(2)
  expect(nextJump(j, 0, 5)).toBe(0)
  expect(nextJump(j, 2, 90)).toBe(0)
  expect(nextJump(j, 1, null)).toBe(2)
})
it('removedFlat: the saved trim and cuts of every piece as flat index ranges', () => {
  const a = track(Array(9).fill(-1)), b = track(Array(4).fill(-1))
  expect(removedFlat([a, b], {keep: [2, 13], cuts: [[5, 6]]})).toEqual([[0, 1], [5, 6], [14, 14]])
  expect(removedFlat([a, b], null)).toEqual([])
})
it('liveJumps: a jump inside a saved cut or the saved trim is left out, and N skips it', () => {
  const pts = timed([10, 300, 10, 300, 10, 300, 10])   // jumps from 1, 3 and 5
  expect(liveJumps(pts, [], [])).toHaveLength(3)
  const live = liveJumps(pts, [], [[3, 4], [0, 0]])
  expect(live).toEqual([{from: 1, to: 2}, {from: 5, to: 6}])
  expect(nextJump(live, 0, null)).toBe(1)
  expect(liveJumps(pts, [], [[6, 7]]).map(j => j.from)).toEqual([1, 3])
})
it('nearJump: N pins a jump by its point, hovering another jump takes over, a removed jump pins nothing', () => {
  const j = [{from: 10, to: 11}, {from: 50, to: 51}]
  expect(nearJump(j, 50, null, 3)).toBe(1)
  expect(nearJump(j, 50, 30, 3)).toBe(1)            // the pointer is on no jump: N's stays
  expect(nearJump(j, 50, 12, 3)).toBe(0)            // hovering the other jump wins over N
  expect(nearJump(j, null, 12, 3)).toBe(0)
  expect(nearJump(j, null, 48, 3)).toBe(1)
  expect(nearJump(j, null, 30, 3)).toBeNull()
  expect(nearJump(j, null, null, 3)).toBeNull()
  // the jump N was on has been cut: the list shifted, and nothing else is picked on its own
  expect(nearJump([{from: 50, to: 51}], 10, null, 3)).toBeNull()
  expect(nearJump([{from: 50, to: 51}], 10, 30, 3)).toBeNull()
  expect(nearJump([{from: 50, to: 51}], 10, 49, 3)).toBe(0)
})
it('nextJump: the first one after the point, then round to the first', () => {
  const j = [{from: 10, to: 11}, {from: 50, to: 51}]
  expect(nextJump(j, null)).toBe(0)
  expect(nextJump(j, 0)).toBe(1)
  expect(nextJump(j, 1)).toBe(0)
  expect(nextJump([], null)).toBeNull()
})
it('scrubLabel: time from the start and speed when timed, metres from the start when not', () => {
  expect(scrubLabel(timed([10, 10, 10, 10]), 3)).toBe('0:03 · 36 km/h')
  const pts = timed(Array(75).fill(10))
  expect(scrubLabel(pts, 75)).toBe('1:15 · 36 km/h')
  expect(scrubLabel(track([0, 0, 0]), 2)).toBe('20 m')
})

import {dragTo, grabAt, laneBins, laneShapes, removedIn} from './timelineModel'
const lane = {start: 10, end: 90, cutFrom: 40, cutTo: 40}
it('dragHandle: the kept part keeps two points', () => {
  expect(dragHandle({...lane, start: 10}, 'start', 95, 100).start).toBe(89)
  expect(dragHandle(lane, 'end', 2, 100).end).toBe(11)
})
it('grabAt: an end within reach, the marked part before the ends, else a new mark', () => {
  expect(grabAt(lane, 12, 3)).toBe('start'); expect(grabAt(lane, 88, 3)).toBe('end'); expect(grabAt(lane, 41, 3)).toBe('new')
  const marked = {...lane, cutFrom: 12, cutTo: 50}
  expect(grabAt(marked, 12, 3)).toBe('cutFrom'); expect(grabAt(marked, 52, 3)).toBe('cutTo')
  expect(grabAt(lane, 45, Infinity)).toBe('start'); expect(grabAt(lane, 60, Infinity)).toBe('end') // a click on the map: the nearest one
  expect(grabAt(marked, 9, 3)).toBe('start') // nearer to the end than to the mark
})
it('dragTo: a new mark needs more than a small move, and stays inside the ends', () => {
  expect(dragTo(lane, 'new', 50, 51, 100, 3)).toBeNull()
  expect(dragTo(lane, 'new', 50, 60, 100, 3)).toEqual({...lane, cutFrom: 50, cutTo: 60})
  expect(dragTo(lane, 'new', 50, 2, 100, 3)).toEqual({...lane, cutFrom: 10, cutTo: 50})
  expect(dragTo(lane, 'new', 2, 7, 100, 3)).toBeNull() // all of it is trimmed away already
  expect(dragTo(lane, 'start', 10, 20, 100, 3)).toEqual({...lane, start: 20})
})
it('dragTo: an end that passes a marked part pushes the mark in', () => {
  const marked = {...lane, cutFrom: 15, cutTo: 50}
  expect(dragTo(marked, 'start', 10, 30, 100, 3)).toEqual({...marked, start: 30, cutFrom: 30})
  expect(dragTo(marked, 'start', 10, 60, 100, 3)).toMatchObject({start: 60, cutFrom: 60, cutTo: 60})
})
it('laneShapes: one outline for skiing, one for climbing, one for what is gone, one for a jump', () => {
  const at = (n: number, rise: number) => track(Array(n).fill(rise))
  const down = at(40, -3).map((p, i) => [...p, i] as (number | null)[])
  const s = laneShapes(laneBins(down, []), [])
  expect(s.ski).toMatch(/^M0 100L/); expect(s.ski.endsWith('z')).toBe(true); expect([s.lift, s.gone, s.jump]).toEqual(['', '', ''])
  const up = at(40, 3).map((p, i) => [...p, i] as (number | null)[])
  expect(laneShapes(laneBins(up, []), []).lift).not.toBe('')
  const cut = laneShapes(laneBins(down, [{from: 20, to: 21}]), [[0, 9]])
  expect(cut.gone).toMatch(/^M0 100/); expect(cut.jump).not.toBe(''); expect(cut.ski).not.toBe('')
  expect(laneShapes(laneBins([], []), [])).toEqual({ski: '', lift: '', gone: '', jump: ''})
})
it('removedIn: the saved cuts, and all that lies outside the ends as they stand now', () => {
  expect(removedIn([[2, 4], [20, 25]], 10, 80, 100)).toEqual([[0, 9], [20, 25], [81, 99]])
  expect(removedIn([[20, 25]], 2, 99, 100)).toEqual([[0, 1], [20, 25]])
  expect(removedIn([], 0, 99, 100)).toEqual([])
})

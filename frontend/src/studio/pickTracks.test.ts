import {expect, it} from 'vitest'
import {descentTrackIds, featureTrackId, pickAt} from './pickTracks'

const f = (...ids: string[]) => ids.map(id => ({id}))

it('lists each track once, in draw order', () => {
  expect(pickAt(f('a', 'b', 'a', 'c', 'b'), null, 10, 10)).toEqual({ids: ['a', 'b', 'c'], index: 0})
})
it('moves to the next track when the same spot is clicked again, and wraps', () => {
  const first = pickAt(f('a', 'b', 'c'), null, 10, 10)
  const second = pickAt(f('a', 'b', 'c'), {x: 10, y: 10, index: first.index}, 12, 11)
  expect(second.index).toBe(1)
  expect(pickAt(f('a', 'b', 'c'), {x: 12, y: 11, index: 2}, 12, 11).index).toBe(0)
})
it('starts again at the first track when the click is more than 4 px away', () => {
  expect(pickAt(f('a', 'b'), {x: 10, y: 10, index: 1}, 15, 10).index).toBe(0)
  expect(pickAt(f('a', 'b'), {x: 10, y: 10, index: 0}, 14, 10).index).toBe(1)
})
it('gives one id and index 0 for a lone track, and nothing for no track', () => {
  expect(pickAt(f('a', 'a'), {x: 1, y: 1, index: 0}, 1, 1)).toEqual({ids: ['a'], index: 0})
  expect(pickAt([], null, 1, 1)).toEqual({ids: [], index: 0})
})

const rows = [{id: 'x1', source: 'archive' as const}, {id: 'day-9', source: 'day' as const}, {id: 'x', source: 'archive' as const}]
const stats = [{id: 1, file: 'x1.gpx'}, {id: 2, file: 'day-9-1.gpx'}, {id: 3, file: 'day-9-2.gpx'}, {id: 4, file: 'x.gpx'}, {id: 5, file: 'gone.gpx'}]
it('maps published descents to the track they came from', () => {
  const m = descentTrackIds(stats, rows)
  expect([...m]).toEqual([[1, 'x1'], [2, 'day-9'], [3, 'day-9'], [4, 'x']])
})
it('reads a track id from an edited line or a published descent', () => {
  const trackOf = new Map([[2, 'day-9']])
  expect(featureTrackId({id: 'abc'}, trackOf)).toBe('abc')
  expect(featureTrackId({d: 2}, trackOf)).toBe('day-9')
  expect(featureTrackId({d: 7}, trackOf)).toBeNull()
  expect(featureTrackId({d: -1}, trackOf)).toBeNull()
  expect(featureTrackId(null, trackOf)).toBeNull()
})

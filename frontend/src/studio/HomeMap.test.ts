import {expect, it, vi} from 'vitest'
vi.mock('maplibre-gl', () => ({default: {}}))
import {homeBounds} from './HomeMap'

it('the view is around the resorts where something waits, else around all', () => {
  const dots = [{resort: 'A', at: [10, 46] as [number, number], waiting: 0}, {resort: 'B', at: [12, 47] as [number, number], waiting: 2}, {resort: 'C', at: [14, 45] as [number, number], waiting: 1}]
  expect(homeBounds(dots)).toEqual([12, 45, 14, 47])
  expect(homeBounds(dots.slice(0, 1))).toEqual([10, 46, 10, 46]); expect(homeBounds([])).toBeNull()
})

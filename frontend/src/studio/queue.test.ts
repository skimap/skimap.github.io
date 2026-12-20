import {expect, it} from 'vitest'
import {nextAfter} from './listModel'

it('opens the next visible row', () => {
  expect(nextAfter(['a', 'b', 'c'], 'a')).toBe('b')
  expect(nextAfter(['a', 'b', 'c'], 'b')).toBe('c')
})
it('is null at the end of the list, never wrapping round', () => {
  expect(nextAfter(['a', 'b', 'c'], 'c')).toBeNull()
})
it('is null when nothing is open, the row is not listed, or the list is empty', () => {
  expect(nextAfter(['a', 'b'], null)).toBeNull()
  expect(nextAfter(['a', 'b'], 'zz')).toBeNull()
  expect(nextAfter([], 'a')).toBeNull()
})

import {describe, expect, it, vi} from 'vitest'
import {addArea, commit, moveUp, removeAt} from './priorityOps'

describe('the priority list helpers', () => {
  it('moves a row up and leaves the first row alone', () => {
    expect(moveUp(['a', 'b', 'c'], 2)).toEqual(['a', 'c', 'b'])
    expect(moveUp(['a', 'b'], 0)).toEqual(['a', 'b'])
  })
  it('removes a row', () => expect(removeAt(['a', 'b', 'c'], 1)).toEqual(['a', 'c']))
  it('appends an area, ignoring one that is already listed', () => {
    expect(addArea(['a'], 'b')).toEqual(['a', 'b'])
    const l = ['a']
    expect(addArea(l, 'a')).toBe(l)
  })
  it('does not change its input', () => {
    const l = ['a', 'b']
    moveUp(l, 1); removeAt(l, 0); addArea(l, 'c')
    expect(l).toEqual(['a', 'b'])
  })
  it('commits the new list when the save works', async () => {
    const save = vi.fn(async () => true)
    expect(await commit(['a', 'b'], ['b', 'a'], save)).toEqual({list: ['b', 'a'], failed: false})
    expect(save).toHaveBeenCalledWith(['b', 'a'])
  })
  it('reverts to the previous list when the save fails', async () => {
    expect(await commit(['a', 'b'], ['b', 'a'], async () => false)).toEqual({list: ['a', 'b'], failed: true})
  })
  it('saves nothing when nothing changed', async () => {
    const save = vi.fn(async () => true)
    const l = ['a']
    expect(await commit(l, l, save)).toEqual({list: l, failed: false})
    expect(save).not.toHaveBeenCalled()
  })
})

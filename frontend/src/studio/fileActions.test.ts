import {expect, it} from 'vitest'
import {applies, callFor, markOf, showSteps, targetsOf} from './fileActions'
import type {Row} from './listModel'

const row = (id: string, p: Partial<Row> = {}) => ({id, source: 'day', state: 'map', checked: false, hidden: false, ...p}) as unknown as Row

it('Approve applies to a file that is not approved, Hide to one that is not hidden, nothing to a binned one', () => {
  expect([applies('approve', row('a')), applies('approve', row('a', {checked: true}))]).toEqual([true, false])
  expect([applies('hide', row('a')), applies('hide', row('a', {hidden: true}))]).toEqual([true, false])
  for (const a of ['approve', 'bin', 'hide', 'official', 'unofficial'] as const) expect(applies(a, row('a', {state: 'bin', official: true}))).toBe(false)
})
it('Official applies to a file without the mark or a hidden one, Unofficial to one with it', () => {
  for (const source of ['day', 'archive'] as const) {
    const plain = row('a', {source, checked: true}), marked = row('a', {source, checked: true, official: true})
    expect([applies('official', plain), applies('unofficial', plain)]).toEqual([true, false])
    expect([applies('official', marked), applies('unofficial', marked)]).toEqual([false, true])
    expect([applies('official', {...marked, hidden: true}), applies('unofficial', {...marked, hidden: true})]).toEqual([true, true])
  }
})
it('routes one file to its own call for Approve and Bin, and everything else to a batch', () => {
  expect(callFor('approve', 1)).toBe('track'); expect(callFor('bin', 1)).toBe('track')
  expect(callFor('hide', 1)).toBe('batch'); expect(callFor('official', 1)).toBe('batch'); expect(callFor('unofficial', 1)).toBe('batch')
  expect(callFor('approve', 2)).toBe('batch'); expect(callFor('bin', 40)).toBe('batch')
})
it('acts on the ticked files, or on the open one when none is ticked', () => {
  const a = row('a'), b = row('b')
  expect(targetsOf([a, b], ['b'], a)).toEqual([b])
  expect(targetsOf([a, b], [], a)).toEqual([a]); expect(targetsOf([a, b], [], null)).toEqual([])
})
it('the switch is on only when every file has the mark', () => {
  const on = row('a', {official: true}), off = row('b')
  expect(markOf([on])).toBe(true); expect(markOf([on, off])).toBe(false); expect(markOf([])).toBe(false)
})
it('shows a hidden file again with the actions the server has: the mark of an archive file ends as it was', () => {
  expect(showSteps(row('a', {hidden: true}))).toEqual(['accept'])
  expect(showSteps(row('a', {hidden: true, source: 'archive'}))).toEqual(['official', 'unofficial'])
  expect(showSteps(row('a', {hidden: true, source: 'archive', official: true}))).toEqual(['official'])
})

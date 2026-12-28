import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {ActionBar, applies, callFor} from './ActionBar'
import type {Row} from './listModel'

const row = (id: string, p: Partial<Row> = {}) => ({id, source: 'day', state: 'map', checked: false, hidden: false, ...p}) as unknown as Row
const render = (selection: string[], rows: Row[], extra: Record<string, unknown> = {}) => renderToStaticMarkup(
  <LangProvider><ActionBar selection={selection} rows={rows} current={null} busy={false} title="Mátra" count={rows.length} canUndo
    onBack={() => {}} onClean={() => {}} onAction={() => {}} {...extra}/></LangProvider>)
const button = (h: string, label: string) => h.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*<span>${label}</span>.*?</button>`))?.[0] ?? ''
const off = (b: string) => /<button[^>]* disabled(="")?[ >]/.test(b)

it('says how many are selected', () => {
  expect(render(['a', 'b', 'c'], [row('a'), row('b'), row('c')])).toContain('3 selected')
  expect(render([], [row('a')])).not.toContain('selected')
})
it('names the resort and counts its files', () => {
  const h = render([], [row('a'), row('b')])
  expect(h).toContain('Mátra'); expect(h).toContain('2 files'); expect(h).toContain('‹ Resorts')
})
it('shows each action with its key', () => {
  const h = render(['a'], [row('a')])
  for (const [label, key] of [['Approve', 'A'], ['Bin', 'B'], ['Hide run', 'H'], ['Official', 'O'], ['Unofficial', 'U'], ['Undo', 'Z'], ['‹ Prev', 'K'], ['Next ›', 'J']]) {
    expect(button(h, label)).toContain(`>${key}</kbd>`)
  }
})
it('disables Approve when the selection is all approved, and enables it when one is not', () => {
  const rows = [row('a', {checked: true}), row('b', {checked: true}), row('c')]
  expect(off(button(render(['a', 'b'], rows), 'Approve'))).toBe(true)
  expect(off(button(render(['a', 'b', 'c'], rows), 'Approve'))).toBe(false)
})
it('disables Hide for files already hidden and for a binned selection', () => {
  expect(off(button(render(['a'], [row('a', {hidden: true})]), 'Hide run'))).toBe(true)
  expect(off(button(render(['a'], [row('a', {state: 'bin'})]), 'Bin'))).toBe(true)
  expect(off(button(render(['a'], [row('a')]), 'Hide run'))).toBe(false)
})
it('disables Undo when there is nothing to undo and everything while busy', () => {
  expect(off(button(render(['a'], [row('a')], {canUndo: false}), 'Undo'))).toBe(true)
  expect(off(button(render(['a'], [row('a')], {busy: true}), 'Approve'))).toBe(true)
})
it('works on the open file when nothing is ticked', () => {
  const a = row('a', {checked: true})
  expect(off(button(render([], [a], {current: a}), 'Approve'))).toBe(true)
  expect(off(button(render([], [a], {current: null}), 'Bin'))).toBe(true)
})
it('with a section open only Approve and Hide are on', () => {
  const h = render([], [row('a')], {section: {hidden: false}})
  expect(off(button(h, 'Approve'))).toBe(false); expect(off(button(h, 'Hide run'))).toBe(false)
  expect(off(button(h, 'Bin'))).toBe(true); expect(off(button(h, 'Official'))).toBe(true); expect(off(button(h, 'Unofficial'))).toBe(true)
})
it('Official applies to a file without the mark or a hidden one, Unofficial to one with it', () => {
  for (const source of ['day', 'archive'] as const) {
    const plain = row('a', {source, checked: true}), marked = row('a', {source, checked: true, official: true})
    expect([applies('official', plain), applies('unofficial', plain)]).toEqual([true, false])
    expect([applies('official', marked), applies('unofficial', marked)]).toEqual([false, true])
    expect([applies('official', {...marked, hidden: true}), applies('unofficial', {...marked, hidden: true})]).toEqual([true, true])
    expect(applies('unofficial', {...marked, state: 'bin'})).toBe(false)
  }
})

it('routes one file to its own call for Approve and Bin, and everything else to a batch', () => {
  expect(callFor('approve', 1)).toBe('track'); expect(callFor('bin', 1)).toBe('track')
  expect(callFor('hide', 1)).toBe('batch'); expect(callFor('official', 1)).toBe('batch'); expect(callFor('unofficial', 1)).toBe('batch')
  expect(callFor('approve', 2)).toBe('batch'); expect(callFor('bin', 40)).toBe('batch')
})

it('has a green "Approve clean files…" button at the end that opens the dialog', () => {
  const h = render([], [row('a')], {cleanCount: 2})
  const plainBtn = (html: string) => html.match(/<button[^>]*>Approve clean files…<\/button>/)?.[0] ?? ''
  const b = plainBtn(h)
  expect(b).toContain('bg-ok')
  expect(h.lastIndexOf('Approve clean files…')).toBeGreaterThan(h.lastIndexOf('Next ›'))
  expect(off(b)).toBe(false)
  expect(off(plainBtn(render([], [row('a')], {cleanCount: 0})))).toBe(true)
})

import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {TrackList, type TrackListProps} from './TrackList'
import type {Row} from './listModel'

const mk = (i: number, o: Partial<Row> = {}): Row => ({
  id: `f${i}`, source: 'archive', label: `dir/file-${i}.gpx`, resort: 'R', skier: null,
  date: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, state: 'unsorted', checked: false, edits: null, points: 5, parts: 1,
  hidden: false, added: null, changed: null, bbox: null, ...o,
})
const noop = () => {}
const render = (p: Partial<TrackListProps> & {rows: Row[]}) => renderToStaticMarkup(
  <LangProvider>
    <TrackList filter="new" query="" selected={new Set()} current={null} onFilter={noop} onQuery={noop} onSelect={noop} {...p}/>
  </LangProvider>)
const count = (h: string, s: string) => h.split(s).length - 1

it('shows the chips with their counts and marks the active one', () => {
  const h = render({rows: [mk(1), mk(2, {warnings: ['jump']}), mk(3, {state: 'map', checked: true})], filter: 'warnings'})
  expect(h).toContain('Unsorted <span class="tabular-nums text-ink-2">2</span>')
  expect(h).toContain('Warnings <span class="tabular-nums text-ink-2">1</span>')
  expect(h).toContain('Approved <span class="tabular-nums text-ink-2">1</span>')
  expect(h).toMatch(/aria-pressed="true"[^>]*>Warnings/)
})
it('draws a row with its file name, time, warning tags and km, and group headers', () => {
  const h = render({rows: [mk(1, {warnings: ['fast', 'jump'], km: 12.34, source: 'day', label: null, skier: 'Anna', added: '2026-01-02T08:15:00Z'})]})
  expect(h).toContain('Anna'); expect(h).toContain('08:15'); expect(h).toContain('12.3')
  expect(h.indexOf('Jump')).toBeLessThan(h.indexOf('Fast'))
  expect(h).toContain('2025/26'); expect(h).toContain('2 January 2026')
})
it('draws only the windowed rows of a long list', () => {
  const h = render({rows: Array.from({length: 1000}, (_, i) => mk(i))})
  expect(count(h, 'role="option"')).toBeLessThanOrEqual(640 / 32 + 20)
  expect(count(h, 'role="option"')).toBeGreaterThan(0)
  expect(h).toContain('Select all 1000')
})
it('keeps a selection the filter hides and says how many are hidden', () => {
  const rows = [mk(1), mk(2, {state: 'map', checked: true})]
  const h = render({rows, filter: 'new', selected: new Set(['f1', 'f2'])})
  expect(h).toContain('2 selected'); expect(h).toContain('1 hidden by the filter')
  expect(render({rows, selected: new Set(['f1'])})).not.toContain('hidden by the filter')
})
it('selects only the visible row in the markup and shows an empty state', () => {
  expect(render({rows: [mk(1)], selected: new Set(['f1'])})).toContain('aria-selected="true"')
  expect(render({rows: [mk(1)], query: 'zzz'})).toContain('No files here')
})

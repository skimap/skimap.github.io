import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {CleanDialog, cleanPlan, CLEAN_MAX, CLEAN_NAMES} from './CleanDialog'
import type {Row} from './listModel'

const row = (i: number) => ({id: `id${i}`, label: `file${i}.gpx`, source: 'archive'}) as unknown as Row
const many = (n: number) => Array.from({length: n}, (_, i) => row(i))
const render = (rows: Row[]) => renderToStaticMarkup(
  <LangProvider><CleanDialog rows={rows} busy={false} onConfirm={() => {}} onCancel={() => {}}/></LangProvider>)

it('shows the count, the first 20 names, a confirm with the count and a cancel', () => {
  const h = render(many(214))
  expect(h).toContain('Approve clean files')
  expect(h).toContain('214')
  expect(h).toContain('file0.gpx'); expect(h).toContain('file19.gpx'); expect(h).not.toContain('file20.gpx')
  expect(h).toContain('and 194 more')
  expect(h).toContain('Approve 214 files')
  expect(h).toContain('Cancel')
  expect(h).toContain('role="dialog"')
})
it('lists a day file by its skier and has no "more" line when all fit', () => {
  const h = render([{...row(1), source: 'day', label: null, person: {id: '4f2a1c', name: 'Anna'}} as Row])
  expect(h).toContain('Anna'); expect(h).not.toContain('more')
  expect(h).toContain('Approve 1 file')
})
it('sends at most 500 ids in one batch and says how many go', () => {
  const plan = cleanPlan(many(CLEAN_MAX + 30), k => k)
  expect(plan.ids).toHaveLength(CLEAN_MAX); expect(plan.total).toBe(CLEAN_MAX + 30)
  expect(plan.names).toHaveLength(CLEAN_NAMES)
  const h = render(many(CLEAN_MAX + 30))
  expect(h).toContain('Approve 500 files'); expect(h).toContain('530')
  expect(h).toContain('500 at a time')
})
it('nothing qualifies: no confirm', () => {
  const h = render([])
  expect(h).toContain('No clean files'); expect(h).not.toContain('Approve 0')
})

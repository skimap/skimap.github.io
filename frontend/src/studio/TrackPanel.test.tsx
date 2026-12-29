import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS, type Lang} from '../i18n'
import type {StudioReport, TrackRow} from './api'
import {TrackPanelView} from './TrackPanel'
import type {Tool} from './ToolRail'
import {draftFor} from './trackTools'

const P = [[[47, 12, 0, 0], [47, 12.001, 0, 1]], [[47.01, 12, 0, 2], [47.02, 12, 0, 3]]]
const base = {state: 'map', checked: false, edits: null, resort: 'Mátra', skier: null, date: null, label: null} as const
const dayRow = {...base, id: 'day-1', source: 'day'} as unknown as TrackRow
const unsortedArchive = {...base, id: 'Mátra 5', source: 'archive', state: 'unsorted', label: 'a/b.gpx'} as unknown as TrackRow
const noop = () => {}
function panel(p: {row: TrackRow; editable: boolean; pieces?: number[][][]; lang?: Lang; reports?: StudioReport[]; problem?: string; tool?: Tool}) {
  const lang = p.lang ?? 'en'
  const pieces = p.pieces ?? []
  return renderToStaticMarkup(
    <TrackPanelView row={p.row} pieces={pieces} editable={p.editable} draft={draftFor(p.row.edits, pieces.flat().length)}
      reports={p.reports ?? []} resorts={['Mátra', 'Kékes']} busy={false} problem={p.problem ? p.problem as never : null}
      tool={p.tool ?? 'select'} t={k => STRINGS[lang][k]} onDraft={noop} onMeta={noop} onReport={noop}/>)
}

it('says an unreadable file cannot be trimmed and shows no sliders', () => {
  const h = panel({row: unsortedArchive, editable: false, tool: 'trim'})
  expect(h).toContain('can&#x27;t be trimmed or cut'); expect(h).not.toContain('type="range"')
})
it('shows the sliders of the active tool only, with point counts in Hungarian', () => {
  const trim = panel({row: dayRow, editable: true, pieces: P, lang: 'hu', tool: 'trim'})
  expect(trim).toContain('Eleje és vége levágása'); expect(trim).toContain('4 pont'); expect(trim).not.toContain('Szakasz kivágása')
  const cut = panel({row: dayRow, editable: true, pieces: P, tool: 'cut'})
  expect(cut).toContain('Cut out a stretch'); expect(cut).not.toContain('Trim the ends')
  const none = panel({row: dayRow, editable: true, pieces: P})
  expect(none).not.toContain('type="range"')
})
it('keeps the action buttons out of the panel: they live in the action bar', () => {
  const h = panel({row: unsortedArchive, editable: true, pieces: P})
  for (const text of ['Add to map', 'Move to bin', 'Mark as checked', 'Save the trim', 'Cut out this stretch']) expect(h).not.toContain(text)
})
it('shows the state line and the details form: resort only for a day, three fields for an archive file', () => {
  const d = panel({row: dayRow, editable: true, pieces: P})
  expect(d).toContain('On the map'); expect(d).toContain('list="studio-resorts"'); expect(d).toContain('Save the details')
  expect(d).not.toContain('type="date"'); expect(d).not.toContain('Skier')
  const a = panel({row: unsortedArchive, editable: false})
  expect(a).toContain('Unsorted, not on the map'); expect(a).toContain('type="date"'); expect(a).toContain('Skier')
})
it('shows the date of the ski day and the marks beside the state', () => {
  const day = {...dayRow, date: '2026-01-05', checked: true} as TrackRow
  expect(panel({row: day, editable: true, pieces: P})).toContain('2026. január 5. · Checked<')
  expect(panel({row: {...day, official: true}, editable: true, pieces: P, lang: 'hu'})).toContain('Ellenőrizve, hivatalos<')
  expect(panel({row: dayRow, editable: true, pieces: P})).toContain('No date · On the map')
})
it('lists the reports of the track with the actions the server accepts', () => {
  const reports = [
    {kind: 'track', target: 'day-1', track: 'day-1', reasons: {gps_error: 2}, hidden: false, official: false},
    {kind: 'descent', target: 'day-1-2', track: 'day-1', reasons: {duplicate: 1}, hidden: true, official: false},
  ] as StudioReport[]
  const h = panel({row: dayRow, editable: true, pieces: P, reports})
  expect(h).toContain('GPS error'); expect(h).toContain('Hide'); expect(h).toContain('Mark as checked'); expect(h).toContain('Keep as is')
  expect(h.match(/Restore/g)?.length).toBe(1)
})
it('shows a problem line', () => {
  expect(panel({row: dayRow, editable: true, pieces: P, problem: 'studio.err.in_bin'})).toContain('restore it first')
})
it('is titled by the skier of the day, never by the raw id', () => {
  const title = (row: TrackRow) => /<h2[^>]*>(.*?)<\/h2>/.exec(panel({row, editable: true, pieces: P}))![1]
  expect(title({...dayRow, person: {id: '4f2a1c', name: 'Anna'}})).toBe('Anna')
  expect(title({...dayRow, person: {id: '4f2a1c', name: null}})).toBe('Skier 4f2a1c')
  expect(title(dayRow)).toBe('Ski day') // an older server
  expect(title(unsortedArchive)).toBe('a/b.gpx')
})

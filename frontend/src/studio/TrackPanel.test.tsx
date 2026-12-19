import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS, type Lang} from '../i18n'
import type {StudioReport, TrackRow} from './api'
import {TrackPanelView} from './TrackPanel'
import {draftFor} from './trackTools'

const P = [[[47, 12, 0, 0], [47, 12.001, 0, 1]], [[47.01, 12, 0, 2], [47.02, 12, 0, 3]]]
const base = {state: 'map', checked: false, edits: null, resort: 'Mátra', skier: null, date: null, label: null} as const
const dayRow = {...base, id: 'day-1', source: 'day'} as unknown as TrackRow
const unsortedArchive = {...base, id: 'Mátra 5', source: 'archive', state: 'unsorted', label: 'a/b.gpx'} as unknown as TrackRow
const noop = () => {}
function panel(p: {row: TrackRow; editable: boolean; pieces?: number[][][]; lang?: Lang; reports?: StudioReport[]; problem?: string}) {
  const lang = p.lang ?? 'en'
  const pieces = p.pieces ?? []
  return renderToStaticMarkup(
    <TrackPanelView row={p.row} pieces={pieces} editable={p.editable} draft={draftFor(p.row.edits, pieces.flat().length)}
      reports={p.reports ?? []} resorts={['Mátra', 'Kékes']} busy={false} problem={p.problem ? p.problem as never : null}
      t={k => STRINGS[lang][k]} onAction={noop} onDraft={noop} onSaveTrim={noop} onCut={noop} onClearEdits={noop}
      onMeta={noop} onReport={noop}/>)
}

it('says an unreadable file cannot be trimmed and hides the trim controls', () => {
  const h = panel({row: unsortedArchive, editable: false})
  expect(h).toContain('can&#x27;t be trimmed or cut'); expect(h).not.toContain('Save the trim'); expect(h).toContain('Add to map')
})
it('shows the trim and cut controls with point counts in Hungarian', () => {
  const h = panel({row: dayRow, editable: true, pieces: P, lang: 'hu'})
  expect(h).toContain('Levágás mentése'); expect(h).toContain('Ezt a szakaszt kivágom'); expect(h).toContain('4 pont')
})
it('offers the undo only for a track with edits', () => {
  expect(panel({row: dayRow, editable: true, pieces: P})).not.toContain('Undo trims and cuts')
  expect(panel({row: {...dayRow, edits: {keep: [1, 3], cuts: []}}, editable: true, pieces: P})).toContain('Undo trims and cuts')
})
it('shows the state line and the details form: resort only for a day, three fields for an archive file', () => {
  const d = panel({row: dayRow, editable: true, pieces: P})
  expect(d).toContain('On the map'); expect(d).toContain('list="studio-resorts"'); expect(d).toContain('Save the details')
  expect(d).not.toContain('type="date"'); expect(d).not.toContain('Skier')
  const a = panel({row: unsortedArchive, editable: false})
  expect(a).toContain('Unsorted, not on the map'); expect(a).toContain('type="date"'); expect(a).toContain('Skier')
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
it('keeps "Cut out this stretch" disabled while both handles sit on the same point', () => {
  const cutButton = (h: string) => h.match(/<button[^>]*>Cut out this stretch<\/button>/)?.[0] ?? ''
  const same = panel({row: dayRow, editable: true, pieces: P})
  expect(cutButton(same)).toMatch(/ disabled(="")?[ >]/)
  const draft = {...draftFor(null, 4), cutFrom: 1, cutTo: 2}
  const wide = renderToStaticMarkup(
    <TrackPanelView row={dayRow} pieces={P} editable draft={draft} reports={[]} resorts={['Mátra']} busy={false} problem={null}
      t={k => STRINGS.en[k]} onAction={noop} onDraft={noop} onSaveTrim={noop} onCut={noop} onClearEdits={noop}
      onMeta={noop} onReport={noop}/>)
  expect(cutButton(wide)).not.toMatch(/ disabled(="")?[ >]/)
})

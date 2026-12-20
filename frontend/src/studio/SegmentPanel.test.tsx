import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS, type Lang} from '../i18n'
import type {DecisionRow, StudioReport} from './api'
import type {StudioSegment} from './data'
import {SegmentPanelView} from './SegmentPanel'

const entry = {shape: {type: 'Polygon', coordinates: []}, resort: 'R', low: false, hidden: false} as unknown as StudioSegment
const stats = {avg: 22.4, max: 31, rough: false, passes: 7, run: 'Piros 2', signed: 1, measured: 2} as never
function panel(p: {decision?: Partial<DecisionRow> | null; lang?: Lang; reported?: StudioReport | null; problem?: string}) {
  const lang = p.lang ?? 'en'
  return renderToStaticMarkup(
    <SegmentPanelView seg="k-1" entry={entry} stats={stats} decision={(p.decision ?? null) as DecisionRow | null} reported={p.reported ?? null}
      busy={false} problem={p.problem ? p.problem as never : null} t={k => STRINGS[lang][k]} onDecide={() => {}} onDismissReport={() => {}}/>)
}

it('says a hidden section is hidden; its Approve and Hide buttons are in the action bar, not here', () => {
  const h = panel({decision: {hide: true}})
  expect(h).not.toContain('Show on the map again'); expect(h).not.toContain('Looks right')
  expect(panel({decision: null, lang: 'hu'})).not.toContain('Rendben van')
  expect(panel({decision: null})).not.toContain('Remove my decision')
})
it('shows the numbers, the state line and the edit form', () => {
  const h = panel({decision: {id: 'd', accept: true}})
  expect(h).toContain('22%'); expect(h).toContain('31%'); expect(h).toContain('Based on 7 recorded runs'); expect(h).toContain('Piros 2')
  expect(h).toContain('Checked'); expect(h).toContain('Remove my decision'); expect(h).toContain('Save the changes')
  expect(h).toContain('As measured'); expect(h).toContain('Run colour')
})
it('disables the colour while no run is named and names the run of a decision', () => {
  expect(panel({decision: null})).toMatch(/<select[^>]*disabled/)
  const h = panel({decision: {id: 'd', run: 'Kék 1', signed: 0}})
  expect(h).toContain('value="Kék 1"'); expect(h).toContain('Changed by hand'); expect(h).not.toMatch(/<select[^>]*disabled/)
})
it('lists the reasons of a reported section with Keep as is', () => {
  const reported = {kind: 'segment', target: 'k-1', reasons: {wrong_grade: 2}} as unknown as StudioReport
  expect(panel({decision: null, reported})).toContain('Keep as is')
  expect(panel({decision: null})).not.toContain('Keep as is')
})
it('shows a problem line', () => {
  expect(panel({decision: null, problem: 'studio.failed'})).toContain('That did not work')
})
it('says nothing about a state for an undecided section whose stats name a run', () => {
  const h = panel({decision: null})
  expect(h).toContain('Piros 2')
  // only the colour select's "none" option says it; no state line and no stats row do
  expect(h.match(/No marked run/g)).toBeNull()
  expect(h.match(/No colour/g)?.length).toBe(1)
  expect(h).not.toMatch(/<p[^>]*>No colour/)
})

it('limits the run name to what the server keeps', () => {
  expect(panel({decision: null})).toMatch(/<input[^>]*maxLength="80"/)
})
it('names the blank colour option in both languages', () => {
  expect(STRINGS.en['studio.seg.noColour']).toBe('No colour')
  expect(STRINGS.hu['studio.seg.noColour']).toBe('Nincs szín')
})

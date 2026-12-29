// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {StudioReport} from './api'
import {FileCard, SeveralCard, type FileCardProps} from './FileCard'
import type {Row} from './listModel'
import {draftFor} from './trackTools'

const en = STRINGS.en
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const row = (p: Partial<Row> = {}) => ({id: 'day-AbCdEf', source: 'day', label: null, person: {id: '4f2a1c', name: 'Anna'}, resort: 'R', skier: null, date: '2020-12-27', added: '2020-12-27T17:42:00Z',
  state: 'map', checked: false, official: false, hidden: false, edits: null, km: 31.42, warnings: [], ...p}) as unknown as Row
const points = Array.from({length: 50}, (_, i) => [47 - i * 1e-4, 16, 1000 - i * 3, i])

const pull = {size: 'medium' as const, onSize: vi.fn()}
function card(p: Partial<FileCardProps> = {}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const f = {onAction: vi.fn(), onReport: vi.fn(), onMeta: vi.fn(), onCut: vi.fn(), onDropCut: vi.fn(), onCutJump: vi.fn(), onReset: vi.fn(), onPrev: vi.fn(), onNext: vi.fn(), onClose: vi.fn(), onDraft: vi.fn(), onEnd: vi.fn(), onScrub: vi.fn(), onShowRemoved: vi.fn(), onPart: vi.fn(), onPutBack: vi.fn()}
  render(<LangProvider><FileCard row={row()} place={{n: 1, of: 8}} wide busy={false} pull={pull} reports={[]} resorts={[]} points={points} jumpList={[]} draft={draftFor(null, 50)}
    editable scrub={null} jump={null} showRemoved={false} removed={null} part={null} {...f} {...p}/></LangProvider>)
  return f
}
const button = (name: string) => screen.queryByRole('button', {name: new RegExp(`^${name}`)})
const click = (name: string) => fireEvent.click(button(name)!)

it('is titled by the skier, never by the raw id, with the date, the time and the length', () => {
  card()
  expect(screen.getByRole('heading').textContent).toBe('Anna')
  expect(document.body.textContent).toContain('27 December 2020 · 17:42 · 31.4 km'); expect(document.body.textContent).not.toContain('day-Ab')
  expect(document.body.textContent).toContain('1 / 8')
})
it('has every action at hand on a laptop', () => {
  const f = card()
  click('Approve'); click('Bin'); click('Hide'); fireEvent.click(screen.getByRole('switch', {name: /^Official/}))
  expect(f.onAction.mock.calls.map(c => c[0])).toEqual(['approve', 'bin', 'hide', 'official'])
  expect(button('More')).toBeNull()
})
it('keeps Approve and Bin at hand on a phone and the rest under More', () => {
  const f = card({wide: false})
  expect(button('Approve')).toBeTruthy(); expect(button('Bin')).toBeTruthy()
  expect(button('Hide')).toBeNull(); expect(screen.queryByRole('switch')).toBeNull()
  click('More')
  click('Hide'); expect(f.onAction).toHaveBeenLastCalledWith('hide')
  expect(screen.getByRole('switch', {name: /^Official/}).getAttribute('aria-checked')).toBe('false')
  click('Close'); expect(f.onClose).toHaveBeenCalled()
})
it('an official file says only that, its switch is on and takes the mark off', () => {
  const f = card({row: row({checked: true, official: true})})
  expect(screen.queryByText(en['studio.card.approved'])).toBeNull(); expect(button('Approve')).toBeNull()
  fireEvent.click(screen.getByRole('switch', {checked: true}))
  expect(f.onAction).toHaveBeenCalledWith('unofficial')
})
it('says that a file is approved, hidden or not on the map; a hidden one can be shown again', () => {
  card({row: row({checked: true})}); expect(screen.getByText(en['studio.card.approved'])).toBeTruthy(); cleanup()
  card({row: row({state: 'unsorted'})}); expect(screen.getByText(en['studio.card.offMap'])).toBeTruthy(); cleanup()
  const f = card({row: row({hidden: true, checked: true})})
  expect(screen.getByText(en['studio.card.hidden'])).toBeTruthy(); expect(screen.queryByText(en['studio.card.approved'])).toBeNull()
  click('Show again'); expect(f.onAction).toHaveBeenCalledWith('show')
})
it('names what looks wrong, and a report with what can be answered to it', () => {
  card({row: row({warnings: ['fast', 'outside']})})
  expect(document.body.textContent).toContain('Too fast, Outside the resort'); cleanup()
  const report = {kind: 'track', target: 'day-1', track: 'day-1', reasons: {not_skiing: 1}, hidden: false} as unknown as StudioReport
  const f = card({reports: [report]})
  click(en['reports.dismiss']); expect(f.onReport).toHaveBeenCalledWith(report, 'dismiss')
  // Hiding and approving are the card's own buttons
  expect(screen.queryAllByRole('button', {name: /^Hide/})).toHaveLength(1)
})
it('offers to cut out a marked part, a jump, and to take the cuts back', () => {
  const f = card({draft: {start: 0, end: 49, cutFrom: 10, cutTo: 20}})
  click('Cut it out'); click('Cancel'); expect(f.onCut).toHaveBeenCalledTimes(1); expect(f.onDropCut).toHaveBeenCalledTimes(1); cleanup()
  const g = card({jumpList: [{from: 5, to: 6}, {from: 30, to: 31}]})
  expect(document.body.textContent).toContain('jumps in 2 places')
  click('Cut the jump'); expect(g.onCutJump).toHaveBeenCalledWith({from: 5, to: 6}); cleanup()
  const h = card({jumpList: [{from: 5, to: 6}, {from: 30, to: 31}], jump: 30})
  click('Cut the jump'); expect(h.onCutJump).toHaveBeenCalledWith({from: 30, to: 31}); cleanup()
  const k = card({row: row({edits: {keep: [2, 49], cuts: []}})})
  click('Undo cuts'); expect(k.onReset).toHaveBeenCalledTimes(1)
})
it('says when a file cannot be cut and when its points are on their way', () => {
  card({editable: false}); expect(document.body.textContent).toContain(en['studio.notEditable']); cleanup()
  card({points: null}); expect(document.body.textContent).toContain(en['studio.card.loading']); expect(document.body.textContent).not.toContain(en['studio.notEditable'])
})
it('Details opens the form in place of the timeline', () => {
  card(); expect(screen.queryByLabelText(en['studio.resort'])).toBeNull()
  click('Details')
  expect(screen.getByLabelText(en['studio.resort'])).toBeTruthy(); expect(screen.queryByTestId('lane')).toBeNull()
})
it('the arrows stop at the ends of the list; a file outside the list has no place', () => {
  card({place: {n: 8, of: 8}})
  expect((screen.getByRole('button', {name: 'Next'}) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', {name: 'Previous'}) as HTMLButtonElement).disabled).toBe(false); cleanup()
  card({place: null}); expect(document.body.textContent).not.toContain(' / ')
})
it('several files: approve, bin, hide and the mark at once, off only when all have it', () => {
  vi.stubGlobal('navigator', {language: 'en'})
  const onAction = vi.fn(), onClear = vi.fn()
  const show = (rows: Row[]) => render(<LangProvider><SeveralCard rows={rows} wide busy={false} total={rows.length} onAll={() => {}} onAction={onAction} onClear={onClear}/></LangProvider>)
  show([row({checked: true, official: true}), row({id: 'b', checked: true})])
  expect(document.body.textContent).toContain('2 selected')
  expect((button('Approve') as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('switch', {checked: false})); expect(onAction).toHaveBeenLastCalledWith('official')
  click('Clear'); expect(onClear).toHaveBeenCalled(); cleanup()
  show([row({official: true}), row({id: 'b', official: true})])
  fireEvent.click(screen.getByRole('switch', {checked: true})); expect(onAction).toHaveBeenLastCalledWith('unofficial')
})

it('small on a phone it keeps the name, the arrows, Bin and Approve; More and a marked part open it', () => {
  pull.onSize.mockClear()
  const small = {wide: false, pull: {...pull, size: 'small' as const}}
  card(small)
  expect(button('Next')).toBeTruthy(); expect(button('Approve')).toBeTruthy(); expect(button('Bin')).toBeTruthy()
  expect(screen.getByTestId('lane').closest('.invisible')).toBeTruthy(); expect(pull.onSize).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', {name: en['studio.card.more']})); expect(pull.onSize).toHaveBeenLastCalledWith('medium')
  cleanup(); pull.onSize.mockClear()
  card({...small, draft: {...draftFor(null, 50), cutFrom: 10, cutTo: 20}}); expect(pull.onSize).toHaveBeenLastCalledWith('medium')
})

const lost = {removed: [{span: [10, 90], why: 'slow', m: 640, drop: 95, points: [[47, 16, 1500], [47.001, 16, 1405]]}], private: false} as NonNullable<FileCardProps['removed']>
it('says how much of the recording was kept, and when much of it is missing', () => {
  card({row: row({km: 2.14, recorded: 23040, warnings: ['cleaned']})})
  expect(document.body.textContent).toContain('2.1 of 23.0 km kept'); expect(document.body.textContent).toContain('Much skiing removed')
})
it('has a switch for the removed parts, on a phone under More; an archive file has none', () => {
  const f = card()
  fireEvent.click(screen.getByRole('switch', {name: 'Removed parts'})); expect(f.onShowRemoved).toHaveBeenCalledWith(true); cleanup()
  card({wide: false}); click('More'); expect(screen.getByRole('switch', {name: 'Removed parts'})).toBeTruthy(); cleanup()
  card({row: row({source: 'archive', label: 'a.gpx'})}); expect(screen.queryByRole('switch', {name: 'Removed parts'})).toBeNull()
})
it('says why the chosen part was removed, and puts it back', () => {
  card({showRemoved: true, removed: lost}); expect(document.body.textContent).toContain('1 removed part'); cleanup()
  const f = card({showRemoved: true, removed: lost, part: 0})
  expect(screen.getByTestId('removed-part').textContent).toContain('Goes down, but too slow for skiing640 m long, 95 m down')
  click('Put back'); expect(f.onPutBack).toHaveBeenCalled()
  click('Cancel'); expect(f.onPart).toHaveBeenCalledWith(null)
})

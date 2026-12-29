// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {DecisionRow, StudioReport} from './api'
import {SectionCard, SectionList, type SectionCardProps} from './SectionCard'

const en = STRINGS.en
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const stats = {avg: 22.4, max: 31, rough: false, passes: 7, run: '2', signed: 1, measured: 2} as never
function card(p: Partial<SectionCardProps> = {}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const f = {onDecide: vi.fn(), onDismissReport: vi.fn(), onClose: vi.fn()}
  render(<LangProvider><SectionCard seg="k-1" name="Run 2, section 3" stats={stats} reason="low" decision={null} reported={null} wide busy={false} pull={{size: 'medium', onSize: () => {}}} {...f} {...p}/></LangProvider>)
  return f
}
const text = () => document.body.textContent
const click = (name: string) => fireEvent.click(screen.getByRole('button', {name: new RegExp(`^${name}`)}))

it('shows the numbers and says why the section waits', () => {
  card()
  for (const s of ['Run 2, section 3', '22%', '31%', 'Black', 'Uncertain data', 'Based on 7 recorded runs', en['studio.sec.tip.low']]) expect(text()).toContain(s)
  expect(text()).not.toContain('k-1')
})
it('says what a number means while it is pointed at', () => {
  card()
  const avg = screen.getByRole('button', {name: /Average steepness/})
  fireEvent.pointerEnter(avg, {pointerType: 'mouse'}); expect(text()).toContain(en['studio.sec.tip.avg']); expect(text()).not.toContain(en['studio.sec.tip.low'])
  fireEvent.pointerLeave(avg, {pointerType: 'mouse'}); expect(text()).toContain(en['studio.sec.tip.low'])
})
it('says what a number means after a tap, and the reason again after a second one', () => {
  card({wide: false})
  const measured = screen.getByRole('button', {name: /Measured colour/})
  fireEvent.click(measured); expect(text()).toContain(en['studio.sec.tip.measured'])
  fireEvent.click(measured); expect(text()).toContain(en['studio.sec.tip.low'])
})
it('approves, hides and shows again', () => {
  const f = card()
  click('Approve'); expect(f.onDecide).toHaveBeenLastCalledWith({accept: true}, 'accept')
  click('Hide'); expect(f.onDecide).toHaveBeenLastCalledWith({hide: true}, 'hide'); cleanup()
  const g = card({decision: {id: 'd', hide: true} as DecisionRow, reason: null})
  expect(text()).toContain(en['studio.seg.state.hidden']); expect(text()).toContain(en['studio.sec.tip.none'])
  click('Show again'); expect(g.onDecide).toHaveBeenLastCalledWith({hide: false}, 'show')
})
it('Name and colour opens the form; a decision can be removed there', () => {
  const f = card({decision: {id: 'd', accept: true, run: '2', signed: 1} as DecisionRow, reason: null})
  expect(screen.queryByLabelText(en['studio.seg.runName'])).toBeNull()
  click('Name and colour')
  const name = screen.getByLabelText(en['studio.seg.runName']) as HTMLInputElement
  expect(name.value).toBe('2'); expect(name.maxLength).toBe(80)
  fireEvent.click(screen.getByRole('radio', {name: en['group.black']}))
  click('Save'); expect(f.onDecide).toHaveBeenLastCalledWith({run: '2', signed: 2, grade: null}, 'save')
  click('Remove my decision'); expect(f.onDecide.mock.calls[f.onDecide.mock.calls.length - 1][1]).toBe('clear')
})
it('the colour of the sign waits for a run name', () => {
  card(); click('Name and colour')
  expect((screen.getByRole('radio', {name: en['group.red']}) as HTMLButtonElement).disabled).toBe(true)
})
it('answers a report', () => {
  const f = card({reason: 'reported', reported: {kind: 'segment', target: 'k-1', reasons: {wrong_steepness: 2}} as unknown as StudioReport})
  click(en['reports.dismiss']); expect(f.onDismissReport).toHaveBeenCalled()
})
it('lists the waiting sections by name, with the colour and why they wait', () => {
  vi.stubGlobal('navigator', {language: 'en'})
  const onOpen = vi.fn()
  const items = [{seg: 'k-1', decision: null, reason: 'drift' as const, resort: 'R'}, {seg: null, decision: 'd9', reason: 'drift' as const, resort: 'R'}]
  render(<LangProvider><SectionList items={items} current="k-1" about={seg => seg === 'k-1' ? {name: 'Run 2', signed: 1, max: '31%'} : {name: 'Section without a name', signed: null, max: ''}} onOpen={onOpen}/></LangProvider>)
  expect(text()).toContain('Run 2'); expect(text()).toContain('Changed since it was checked'); expect(text()).not.toContain('d9')
  expect(screen.getAllByRole('button')[0].getAttribute('aria-current')).toBe('true')
  fireEvent.click(screen.getAllByRole('button')[1]); expect(onOpen).toHaveBeenCalledWith(items[1]); cleanup()
  render(<LangProvider><SectionList items={[]} current={null} about={() => ({name: '', signed: null, max: ''})} onOpen={onOpen}/></LangProvider>)
  expect(text()).toContain(en['studio.sections.empty'])
})

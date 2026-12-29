// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {LogEntry} from './api'

const api = vi.hoisted(() => ({studioLog: vi.fn(), undo: vi.fn()}))
vi.mock('./api', () => api)
import ChangesView, {dayTitle, entryTarget, entryTitle, undoProblem, whoLabel} from './ChangesView'

const en = (k: keyof typeof STRINGS.en) => STRINGS.en[k]
const at = (s: string) => Date.parse(s) / 1000
const e = (over: Partial<LogEntry>): LogEntry => ({id: 1, at: at('2026-12-19T09:05:00'), role: 'editor', who: 'abc123',
  action: 'bin', kind: 'track', target: 'Mátra 5', undone: false, undoable: true, ...over})
const says = (over: Partial<LogEntry>) => [entryTitle(e(over), en), entryTarget(e(over), en)]
const page = (entries: LogEntry[], more = false) => ({ok: true, data: {entries, more}})
const onChanged = vi.fn()
const show = async () => { await act(async () => { render(<LangProvider><ChangesView token="t" onChanged={onChanged}/></LangProvider>) }) }
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', {name})) }) }
const lines = () => screen.getAllByRole('listitem').map(li => li.textContent?.replace(/\u00a0/g, ' '))

beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}); vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-12-19T12:00:00')}) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('says what happened and to what', () => {
  expect(says({})).toEqual(['Moved to the bin', 'Mátra 5'])
  expect(says({target: 'day-u1'})).toEqual(['Moved to the bin', 'Ski day'])
  expect(says({target: 'day-u1', person: {id: '4f2a1c', name: 'Anna'}})[1]).toBe('Anna')
  expect(says({kind: 'descent', target: 'u1-0', person: {id: '4f2a1c', name: null}})[1]).toBe('Skier 4f2a1c')
  expect(says({action: 'decide', kind: 'segment', target: 's1'})).toEqual(['Decision', 'Slope section'])
  expect(says({action: 'link', kind: 'passkey', target: 'x'})).toEqual(['Sign-in method added', ''])
  expect(says({action: 'undo_map', kind: 'build', target: '20261222-0217-beef123'})).toEqual(['Put the previous map back', ''])
  expect(says({action: 'weird', target: 'A'})).toEqual(['weird', 'A'])
})
it('says how many files an action was on, and which when it was one; an older server does not tell', () => {
  const batch = {action: 'batch:hide', kind: 'tracks', target: ''}
  expect(says({...batch, files: 4})).toEqual(['4 files hidden', ''])
  expect(says({...batch, files: 1, target: 'day-u1', person: {id: '4f2a1c', name: 'Anna'}})).toEqual(['Hidden', 'Anna'])
  expect(says(batch)).toEqual(['Several files hidden', ''])
  expect(says({action: 'undo', kind: 'tracks', target: '', files: 4})).toEqual(['A change undone', '4 files'])
})
it('names who made a change', () => {
  expect(whoLabel(e({name: 'Éva'}), en)).toBe('Éva (editor)')
  expect(whoLabel(e({name: null}), en)).toBe('Editor …abc123')
  expect(whoLabel(e({role: 'visitor'}), en)).toBe('Visitor …abc123')
})
it('explains a refused undo', () => {
  expect(en(undoProblem('changed_since'))).toBe('It changed again since then: undo the newer change first.')
  expect(undoProblem('nope')).toBe('studio.failed'); expect(undoProblem(undefined)).toBe('studio.failed')
})
it('writes the day of a change: today, yesterday, then the date, with the year when it is another one', () => {
  const now = new Date('2026-12-19T00:30:00'), day = (s: string) => dayTitle(new Date(s), now, 'hu', k => STRINGS.hu[k])
  expect(['2026-12-19T00:10:00', '2026-12-18T23:50:00', '2026-12-01T10:00:00', '2025-12-31T10:00:00'].map(day)).toEqual(['Ma', 'Tegnap', 'december 1.', '2025. december 31.'])
})
it('lists the changes by day, with Undo only where it can be', async () => {
  api.studioLog.mockResolvedValue(page([e({id: 3}), e({id: 2, undone: true, at: at('2026-12-18T18:30:00')}), e({id: 1, action: 'undo', undoable: false, at: at('2026-12-18T08:00:00')})]))
  await show()
  expect(screen.getAllByRole('heading', {level: 3}).map(h => h.textContent)).toEqual(['Today', 'Yesterday'])
  expect(lines()[0]).toContain('Mátra 5 · 09:05 · Editor …abc123'); expect(lines()[1]).toContain('Undone')
  expect(screen.getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Undo: Moved to the bin, Mátra 5'])
})
it('an undone line stays where it is, older pages too, and the new line comes on top', async () => {
  const old = [e({id: 9}), e({id: 8, target: 'B'})], older = [e({id: 7, target: 'C'})]
  api.studioLog.mockResolvedValueOnce(page(old, true)).mockResolvedValueOnce(page(older, true))
    .mockResolvedValueOnce(page([e({id: 10, action: 'undo', undoable: false, target: 'C'}), old[0]], true))
  api.undo.mockResolvedValue({ok: true})
  await show(); await press('Show older changes'); expect(api.studioLog).toHaveBeenLastCalledWith(8, 't')
  await press(/, C$/); expect(api.undo).toHaveBeenCalledWith(7, 't'); expect(onChanged).toHaveBeenCalled()
  expect(lines()).toHaveLength(4); expect(lines()[0]).toContain('A change undone'); expect(lines()[3]).toContain('Undone')
  expect(screen.getByRole('button', {name: 'Show older changes'})).toBeTruthy()
})
it('a refused undo is explained at its line', async () => {
  api.studioLog.mockResolvedValue(page([e({id: 2}), e({id: 1, target: 'B'})])); api.undo.mockResolvedValue({ok: false, code: 'gone'})
  await show(); await press(/, B$/)
  expect(within(screen.getAllByRole('listitem')[1]).getByRole('alert').textContent).toBe('It no longer exists.')
})
it('says when there is nothing yet, and offers another try when the list could not be read', async () => {
  api.studioLog.mockResolvedValueOnce({ok: false}).mockResolvedValueOnce(page([]))
  await show(); expect(screen.getByRole('alert')).toBeTruthy(); expect(screen.queryByText('No changes yet')).toBeNull()
  await press('Try again'); expect(screen.queryByRole('alert')).toBeNull(); expect(screen.getByText('No changes yet')).toBeTruthy()
})

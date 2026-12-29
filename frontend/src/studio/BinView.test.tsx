// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {Role, TrackRow} from './api'

const api = vi.hoisted(() => ({studioBin: vi.fn(), emptyBin: vi.fn(), trackAction: vi.fn()}))
vi.mock('./api', () => api)
import BinView from './BinView'

const day = {id: 'day-1', source: 'day', state: 'bin', resort: 'Mátra', date: '2026-12-01', label: null, person: {id: '4f2a1c', name: 'Anna'}, changed: Date.UTC(2026, 11, 3, 10) / 1000} as unknown as TrackRow
const file = {id: 'Mátra 5', source: 'archive', state: 'bin', resort: null, date: null, label: 'a/Mátra 5.gpx', changed: null} as unknown as TrackRow
const onChanged = vi.fn()
async function bin(role: Role, tracks: TrackRow[] | null) {
  api.studioBin.mockResolvedValue(tracks ? {ok: true, data: {tracks}} : {ok: false})
  await act(async () => { render(<LangProvider><BinView token="t" role={role} onChanged={onChanged}/></LangProvider>) })
}
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', {name})) }) }
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}); vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-12-19T12:00:00')}) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('names what is in the bin, with its day, its resort and since when it is there', async () => {
  await bin('owner', [day, file])
  expect(screen.getAllByRole('listitem').map(li => li.textContent?.replace(/\u00a0/g, ' '))).toEqual([
    expect.stringContaining('Anna1 Dec · Mátra · In the bin since 3 Dec'), expect.stringContaining('Mátra 5.gpxNo date')])
})
it('puts a file back', async () => {
  await bin('editor', [day]); api.trackAction.mockResolvedValue({ok: true}); api.studioBin.mockResolvedValue({ok: true, data: {tracks: []}})
  await press('Restore: Anna')
  expect(api.trackAction).toHaveBeenCalledWith('day-1', 'restore', {}, 't'); expect(onChanged).toHaveBeenCalled()
  expect(screen.getByText('The bin is empty')).toBeTruthy()
})
it('only the owner empties it, after a second press', async () => {
  await bin('editor', [day]); expect(screen.queryByRole('button', {name: 'Empty the bin'})).toBeNull(); cleanup()
  await bin('owner', [day, file]); api.emptyBin.mockResolvedValue({ok: true, data: {removed: 2}})
  await press('Empty the bin'); expect(api.emptyBin).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toContain('Delete everything in the bin for good? (2 in the bin)')
  await press('Cancel'); expect(screen.queryByRole('alert')).toBeNull()
  await press('Empty the bin'); await press('Delete for good'); expect(api.emptyBin).toHaveBeenCalledWith('t')
})
it('does not call the bin empty when it could not be read', async () => {
  await bin('owner', null)
  expect(screen.getByRole('alert').textContent).toContain('That did not work'); expect(screen.queryByText('The bin is empty')).toBeNull()
  api.studioBin.mockResolvedValue({ok: true, data: {tracks: [day]}}); await press('Try again'); expect(screen.getByText('Anna')).toBeTruthy()
})
it('words the empty confirmation for anything in the bin', () => { expect(STRINGS.hu['studio.emptyConfirm']).not.toContain('nap') })

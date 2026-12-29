// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {TrackRow} from './api'
import {DetailsForm} from './DetailsForm'

const en = STRINGS.en
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function panel(p: Partial<TrackRow> = {}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const onMeta = vi.fn()
  const row = {id: 'day-1', source: 'archive', state: 'map', added: '2026-12-01', label: 'a.gpx', resort: 'Kaprun', skier: null, date: null, ...p} as unknown as TrackRow
  const onCancel = vi.fn()
  render(<LangProvider><DetailsForm row={row} resorts={['Kaprun', 'Hochkar', 'Kreischberg']} towns={new Map([['Kreischberg', [{km: 6.5, names: ['Murau']}]]])}
    busy={false} onMeta={onMeta} onCancel={onCancel}/></LangProvider>)
  const type = (name: string) => fireEvent.change(screen.getByLabelText(en['studio.resort']), {target: {value: name}})
  const save = () => fireEvent.click(screen.getByRole('button', {name: en['studio.saveDetails']}))
  return {onMeta, onCancel, type, save}
}

it('saves a resort from the list at once', () => {
  const {onMeta, type, save} = panel()
  type('Hochkar'); save()
  expect(onMeta).toHaveBeenCalledTimes(1)
  expect(onMeta.mock.calls[0][0]).toMatchObject({resort: 'Hochkar'})
  expect(onMeta.mock.calls[0][0]).not.toHaveProperty('new')
})
it('asks before a name that is not in the list starts a ski area of its own', () => {
  const {onMeta, type, save} = panel()
  type('Hochkarr'); save()
  expect(onMeta).not.toHaveBeenCalled()
  fireEvent.click(screen.getAllByRole('button', {name: en['studio.cancel']})[0])
  expect(onMeta).not.toHaveBeenCalled()
  save()
  fireEvent.click(screen.getByRole('button', {name: en['studio.newResortYes']}))
  expect(onMeta.mock.calls[0][0]).toMatchObject({resort: 'Hochkarr', new: true})
})
it('offers the resorts near a town that was typed, and saves the one picked without asking', () => {
  const {onMeta, type, save} = panel()
  type('murau')
  fireEvent.click(screen.getByRole('button', {name: 'Kreischberg · Murau'}))
  expect((screen.getByLabelText(en['studio.resort']) as HTMLInputElement).value).toBe('Kreischberg')
  expect(screen.queryByRole('group', {name: en['studio.nearTown']})).toBeNull()
  save()
  expect(onMeta.mock.calls[0][0]).toMatchObject({resort: 'Kreischberg'})
  expect(onMeta.mock.calls[0][0]).not.toHaveProperty('new')
})
it('offers nothing for a resort of the list or for a letter or two', () => {
  const {type} = panel()
  for (const name of ['Kreischberg', 'mu', '']) {
    type(name)
    expect(screen.queryByRole('group', {name: en['studio.nearTown']})).toBeNull()
  }
})
it('a ski day has only its resort to change, an archive file its skier and date too; Cancel closes', () => {
  const {onCancel} = panel({source: 'day'})
  expect(screen.queryByLabelText(en['studio.skier'])).toBeNull(); expect(screen.queryByLabelText(en['studio.date'])).toBeNull()
  fireEvent.click(screen.getByRole('button', {name: en['studio.cancel']}))
  expect(onCancel).toHaveBeenCalledTimes(1)
  cleanup(); panel()
  expect(screen.getByLabelText(en['studio.skier'])).toBeTruthy(); expect(screen.getByLabelText(en['studio.date'])).toBeTruthy()
})

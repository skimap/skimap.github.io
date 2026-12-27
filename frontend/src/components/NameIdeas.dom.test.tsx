// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import NameIdeas from './NameIdeas'

const PLACE = {area: 'a1', lat: 47.9, lon: 20.4, near: 'Eger, HU'}
const decide = vi.fn(), place = vi.fn()
const show = (p: Partial<Parameters<typeof NameIdeas>[0]>) => render(<LangProvider><NameIdeas busy={false} onDecide={decide} onShowPlace={place} {...p}/></LangProvider>)
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('approves the corrected name, rejects, and shows the place', () => {
  show({names: [{...PLACE, id: 7, name: 'Sikfokut', added: '2026-12-26'}]})
  screen.getByText('Place: Eger, HU')
  fireEvent.change(screen.getByRole('textbox'), {target: {value: ' Síkfőkút '}})
  fireEvent.click(screen.getByText('Approve'))
  expect(decide).toHaveBeenLastCalledWith({action: 'approve', id: 7, name: 'Síkfőkút'})
  fireEvent.click(screen.getByText('Show on map'))
  expect(place).toHaveBeenCalledWith([47.9, 20.4], 'Síkfőkút')
  fireEvent.click(screen.getByText('Reject'))
  expect(decide).toHaveBeenLastCalledWith({action: 'reject', id: 7})
})
it('lists the approved names with Take back', () => {
  show({names: [], named: [{...PLACE, name: 'Síkfőkút'}]})
  screen.getByText('No new name suggestions.')
  fireEvent.click(screen.getByText('Take back'))
  expect(decide).toHaveBeenCalledWith({action: 'take_back', area: 'a1'})
})
it('shows nothing with an older day server', () => {
  expect(show({}).container.textContent).toBe('')
})

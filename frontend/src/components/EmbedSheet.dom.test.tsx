// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import type {Resort} from '../resort/resorts'
import EmbedSheet from './EmbedSheet'

const RESORT: Resort = {id: 'a', slug: 'flachau', name: 'Flachau', box: [13, 47, 13.1, 47.1], recordings: 1, marked: 1, runs: []}
const writeText = vi.fn()
const code = () => (screen.getByRole('textbox') as HTMLTextAreaElement).value
beforeEach(() => {
  vi.stubGlobal('navigator', {language: 'en', clipboard: {writeText}})
  render(<LangProvider><EmbedSheet resort={RESORT} onClose={() => {}}/></LangProvider>)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('writes the code for the chosen language and height, its title in that language too', () => {
  expect(code()).toContain('/embed/?terep=flachau&amp;lang=en" title="Flachau: map of how steep the runs are"')
  fireEvent.click(screen.getByRole('radio', {name: 'Magyar'}))
  fireEvent.click(screen.getByRole('radio', {name: '600 px'}))
  expect(code()).toContain('&amp;lang=hu" title="Flachau: a pályák meredeksége térképen" width="100%" height="600"')
})
it('copies the code and says so, until the code changes', async () => {
  writeText.mockResolvedValue(undefined)
  fireEvent.click(screen.getByText('Copy the code'))
  await screen.findByText('Code copied')
  expect(writeText).toHaveBeenCalledWith(code())
  fireEvent.click(screen.getByRole('radio', {name: '400 px'}))
  expect(screen.queryByText('Code copied')).toBeNull()
})
it('selects the code when it cannot be copied', async () => {
  writeText.mockRejectedValue(new Error('refused'))
  fireEvent.click(screen.getByText('Copy the code'))
  await screen.findByText(/Select the code/)
  const field = screen.getByRole('textbox') as HTMLTextAreaElement
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, code().length])
})

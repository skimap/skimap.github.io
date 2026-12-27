// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const net = vi.hoisted(() => ({suggestName: vi.fn()}))
const auth = vi.hoisted(() => ({setToken: vi.fn()}))
vi.mock('../day/client', async orig => ({...await orig<object>(), ...net}))
vi.mock('../day/auth', () => auth)
import SuggestName from './SuggestName'

const PLACE = {area: 'a1', lat: 47.9, lon: 20.4, near: 'Eger, HU'}
const signIn = vi.fn()
const show = (token: string | null, place = PLACE) => render(<LangProvider><SuggestName place={place} token={token} onNeedSignIn={signIn}/></LangProvider>)
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), {target: {value: text}})
const send = () => fireEvent.click(screen.getByText('Send'))
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('sends the trimmed name with the place and says thanks', async () => {
  net.suggestName.mockResolvedValue({ok: true, data: undefined})
  show('t')
  fireEvent.click(screen.getByTestId('suggest-open'))
  expect((screen.getByText('Send') as HTMLButtonElement).disabled).toBe(true)
  type('  Síkfőkút ')
  send()
  await screen.findByTestId('suggest-done')
  expect(net.suggestName).toHaveBeenCalledWith(PLACE, 'Síkfőkút', 't')
})
it('brings the thanks into sight, which takes the place of a taller form', async () => {
  const seen: (string | undefined)[] = []
  Element.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.dataset.testid) }
  try {
    net.suggestName.mockResolvedValue({ok: true, data: undefined})
    show('t')
    fireEvent.click(screen.getByTestId('suggest-open'))
    type('Hill')
    send()
    await screen.findByTestId('suggest-done')
    expect(seen).toEqual(['suggest-form', 'suggest-done'])
  } finally { delete (Element.prototype as {scrollIntoView?: unknown}).scrollIntoView }
})
it('keeps what was typed through the sign-in, for that place only', () => {
  show(null)
  fireEvent.click(screen.getByTestId('suggest-open'))
  type('Hill')
  send()
  expect(signIn).toHaveBeenCalledOnce()
  expect(net.suggestName).not.toHaveBeenCalled()
  cleanup()
  show('t', {...PLACE, area: 'other'})
  expect(screen.queryByRole('textbox')).toBeNull()
  cleanup()
  show('t')
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Hill')
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.getByTestId('suggest-open')).toBeTruthy()
})
it.each([[409, 'already_named', 'has a new name already'], [429, 'name_limit', "today's limit"], [503, 'names_full', 'Too many'],
  [400, 'bad_name', 'cannot be a name'], ['offline', undefined, 'No connection'], [500, 'server_error', 'did not go through']])('says why it failed: %s %s', async (status, code, text) => {
  net.suggestName.mockResolvedValue({ok: false, status, code})
  show('t')
  fireEvent.click(screen.getByTestId('suggest-open'))
  type('Hill')
  send()
  expect((await screen.findByTestId('suggest-problem')).textContent).toContain(text)
  fireEvent.click(screen.getByText('Cancel'))
})
it('asks to sign in again when the session has ended', async () => {
  net.suggestName.mockResolvedValue({ok: false, status: 401, code: 'sign_in'})
  show('old')
  fireEvent.click(screen.getByTestId('suggest-open'))
  type('Hill')
  send()
  await screen.findByTestId('suggest-problem')
  expect(auth.setToken).toHaveBeenCalledWith(null)
  expect(signIn).toHaveBeenCalledOnce()
})

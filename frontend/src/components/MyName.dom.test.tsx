// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const net = vi.hoisted(() => ({saveMyName: vi.fn(), me: vi.fn()}))
vi.mock('../day/client', async orig => ({...await orig<object>(), ...net}))
import {notePersonName, personNameOf} from '../day/person'
import GroupSheet from './GroupSheet'
import MyName from './MyName'

let n = 0, token = ''
beforeEach(() => { token = `t${n++}`; vi.stubGlobal('navigator', {language: 'en'}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })
const show = () => render(<LangProvider><MyName token={token}/></LangProvider>)
const field = () => screen.getByLabelText('Your name') as HTMLInputElement
const button = () => screen.getByText('Save') as HTMLButtonElement

it('saves a name, shows it as it was kept, and takes it away again', async () => {
  act(() => notePersonName(token, null))
  show()
  expect(button().disabled).toBe(true)
  net.saveMyName.mockResolvedValueOnce({ok: true, data: {name: 'Kovács Anna'}})
  fireEvent.change(field(), {target: {value: ' Kovács  Anna\u202e '}})
  fireEvent.click(button())
  await screen.findByText('Saved.')
  expect(net.saveMyName).toHaveBeenCalledWith('Kovács  Anna', token) // without what a paste brings along
  expect([field().value, personNameOf(token), button().disabled]).toEqual(['Kovács Anna', 'Kovács Anna', true])
  net.saveMyName.mockResolvedValueOnce({ok: true, data: {name: null}})
  fireEvent.change(field(), {target: {value: ''}})
  fireEvent.submit(screen.getByTestId('account-name'))
  await screen.findByText('Your name is deleted.')
  expect([field().value, personNameOf(token)]).toEqual(['', null])
})
it('keeps what was typed when it could not be saved', async () => {
  act(() => notePersonName(token, 'Anna'))
  show()
  net.saveMyName.mockResolvedValueOnce({ok: false, status: 'offline'}).mockResolvedValueOnce({ok: false, status: 400, code: 'bad_name'})
  fireEvent.change(field(), {target: {value: 'Béla'}})
  fireEvent.click(button())
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Try again'))
  expect([field().value, personNameOf(token)]).toEqual(['Béla', 'Anna'])
  fireEvent.click(button())
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This name cannot be used'))
})
it('shows nothing until the server said the name, or when it has none to say', () => {
  show()
  expect(screen.queryByTestId('account-name')).toBeNull()
})

const group = (suggested: string | null) => (
  <LangProvider><GroupSheet open onClose={() => {}} status="idle" sessionName="Régi" suggested={suggested} members={[]} me="m" onStart={async () => null}
    onInvite={() => {}} onStop={() => {}} onFly={() => {}}/></LangProvider>
)
it('fills in the name of the account for a group, but never over what was typed', () => {
  const {rerender} = render(group(null))
  expect(field().value).toBe('Régi')
  rerender(group('Anna'))
  expect(field().value).toBe('Anna')
  fireEvent.change(field(), {target: {value: 'Panni'}})
  rerender(group('Anna B'))
  expect(field().value).toBe('Panni')
})

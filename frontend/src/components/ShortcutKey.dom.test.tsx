// @vitest-environment jsdom
import {useState} from 'react'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const net = vi.hoisted(() => ({makeAddKey: vi.fn(), dropAddKey: vi.fn()}))
const auth = vi.hoisted(() => ({setToken: vi.fn()}))
const URL_OK = 'https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef'
vi.mock('../day/shortcut', async orig => ({...await orig<object>(), ...net, shortcutUrl: () => URL_OK}))
vi.mock('../day/auth', () => auth)
import type {AddKey} from '../day/shortcut'
import ShortcutKey from './ShortcutKey'

const ok = (data: unknown) => Promise.resolve({ok: true, data})
const copied: string[] = []
beforeEach(() => {
  vi.stubGlobal('navigator', {language: 'en', userAgent: 'iPhone', clipboard: {writeText: async (s: string) => { copied.push(s) }}})
  copied.length = 0
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })
function Page({first}: {first: AddKey | null}) {
  const [key, setKey] = useState(first)
  return <ShortcutKey token="t" info={key} onInfo={setKey}/>
}
const show = (first: AddKey | null) => render(<LangProvider><Page first={first}/></LangProvider>)

it('makes a key, shows it once with the steps, and copies it', async () => {
  net.makeAddKey.mockReturnValue(ok({secret: 'the-key'}))
  show(null)
  fireEvent.click(await screen.findByTestId('shortcut-make'))
  expect((await screen.findByTestId('shortcut-secret')).textContent).toBe('the-key')
  expect(screen.getByText('Open the shortcut').getAttribute('href')).toBe(URL_OK)
  fireEvent.click(screen.getByTestId('shortcut-copy'))
  await waitFor(() => expect(screen.getByTestId('shortcut-copy').textContent).toBe('Copied'))
  expect(copied).toEqual(['the-key'])
  cleanup()
  show({made: '2026-12-26', used: null, days: 0})
  await screen.findByText('Key made on 26 December 2026. Not used yet.')
  expect(screen.queryByTestId('shortcut-secret')).toBeNull()
})
it('says when the key was used, and switches it off', async () => {
  net.dropAddKey.mockReturnValue(ok(undefined))
  show({made: '2026-12-01', used: '2026-12-26T15:00:00Z', days: 3})
  await screen.findByText('Days added with the key: 3. Last on 26 December 2026.')
  fireEvent.click(screen.getByTestId('shortcut-off'))
  await waitFor(() => expect(screen.queryByTestId('shortcut-off')).toBeNull())
  expect(screen.getByTestId('shortcut-make').textContent).toBe('Make a key')
})
it('says when it did not work, and signs out when the session ended', async () => {
  net.makeAddKey.mockResolvedValueOnce({ok: false, status: 'offline'}).mockResolvedValueOnce({ok: false, status: 401})
  show(null)
  fireEvent.click(await screen.findByTestId('shortcut-make'))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByTestId('shortcut-make'))
  await waitFor(() => expect(auth.setToken).toHaveBeenCalledWith(null))
})

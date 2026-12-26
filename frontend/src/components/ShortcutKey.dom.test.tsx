// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const net = vi.hoisted(() => ({addKey: vi.fn(), makeAddKey: vi.fn(), dropAddKey: vi.fn()}))
const auth = vi.hoisted(() => ({setToken: vi.fn()}))
const URL_OK = 'https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef'
vi.mock('../day/shortcut', async orig => ({...await orig<object>(), ...net, shortcutUrl: () => URL_OK}))
vi.mock('../day/auth', () => auth)
import ShortcutKey from './ShortcutKey'

const ok = (data: unknown) => Promise.resolve({ok: true, data})
const copied: string[] = []
beforeEach(() => {
  vi.stubGlobal('navigator', {language: 'en', userAgent: 'iPhone', clipboard: {writeText: async (s: string) => { copied.push(s) }}})
  copied.length = 0
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })
const show = () => render(<LangProvider><ShortcutKey token="t" owner={false}/></LangProvider>)

it('makes a key, shows it once with the steps, and copies it', async () => {
  net.addKey.mockReturnValue(ok({key: null}))
  net.makeAddKey.mockReturnValue(ok({secret: 'the-key'}))
  show()
  fireEvent.click(await screen.findByTestId('shortcut-make'))
  expect((await screen.findByTestId('shortcut-secret')).textContent).toBe('the-key')
  expect(screen.getByText('Open the shortcut').getAttribute('href')).toBe(URL_OK)
  fireEvent.click(screen.getByTestId('shortcut-copy'))
  await waitFor(() => expect(screen.getByTestId('shortcut-copy').textContent).toBe('Copied'))
  expect(copied).toEqual(['the-key'])
  cleanup()
  net.addKey.mockReturnValue(ok({key: {made: '2026-12-26', used: null, days: 0}}))
  show()
  await screen.findByText('Key made on 26 December 2026. Not used yet.')
  expect(screen.queryByTestId('shortcut-secret')).toBeNull()
})
it('says when the key was used, and switches it off', async () => {
  net.addKey.mockReturnValue(ok({key: {made: '2026-12-01', used: '2026-12-26T15:00:00Z', days: 3}}))
  net.dropAddKey.mockReturnValue(ok(undefined))
  show()
  await screen.findByText('Days added with the key: 3. Last on 26 December 2026.')
  fireEvent.click(screen.getByTestId('shortcut-off'))
  await waitFor(() => expect(screen.queryByTestId('shortcut-off')).toBeNull())
  expect(screen.getByTestId('shortcut-make').textContent).toBe('Make a key')
})
it('says when it did not work, and signs out when the session ended', async () => {
  net.addKey.mockReturnValue(ok({key: null}))
  net.makeAddKey.mockResolvedValueOnce({ok: false, status: 'offline'}).mockResolvedValueOnce({ok: false, status: 401})
  show()
  fireEvent.click(await screen.findByTestId('shortcut-make'))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByTestId('shortcut-make'))
  await waitFor(() => expect(auth.setToken).toHaveBeenCalledWith(null))
})
it('shows nothing with a day server that knows no such key', async () => {
  net.addKey.mockResolvedValue({ok: false, status: 404})
  show()
  await waitFor(() => expect(net.addKey).toHaveBeenCalled())
  expect(screen.queryByTestId('account-shortcut')).toBeNull()
})

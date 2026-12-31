// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {getToken, setToken} from '../day/auth'

const net = vi.hoisted(() => ({answers: {} as Record<string, unknown>}))
import AccountSheet from './AccountSheet'
import AccountWindow from './AccountWindow'

vi.mock('../day/client', async orig => {
  const real = await orig<typeof import('../day/client')>()
  const say = (path: string) => async () => path in net.answers ? {ok: true, data: net.answers[path]} : {ok: false, status: 'offline'}
  return {...real, dayEnabled: () => true, me: say('me'), myPasskeys: say('passkeys'), myUploads: say('uploads'), limits: say('limits'), buildState: say('build'), backupState: say('backup'),
    uploadRoom: say('room'), getPriority: say('priority'), pushKey: say('pushKey'),
    dayRequest: async (path: string, init?: RequestInit) => init?.method === 'POST' && path === '/day/speed' ? {ok: true, data: {...SPEED, on: false, kmh: null}} : say(path)()}
})
const SPEED = {on: true, days: 5, needed: 2, waiting: false, factors: [1, 1, 1, 1], kmh: [20, 22, 19, null]}
const close = vi.fn(), days = vi.fn(), reports = vi.fn()
const sheet = (token = 't', owner = false, open = true) => (
  <LangProvider><AccountSheet open={open} onClose={close} token={token} owner={owner} reportCount={2} onReports={reports} onYourDays={days} onSignOut={async () => {}}/></LangProvider>)
const row = (id: string) => screen.getByTestId(`account-row-${id}`)
const heading = () => screen.getByRole('heading', {level: 2}).textContent

beforeEach(() => {
  vi.stubGlobal('navigator', {language: 'en', userAgent: 'test'})
  setToken('t')
  net.answers = {me: {id: 'me-1', owner: false, passkeys: 1, google: true, name: 'Anna'}, passkeys: {passkeys: []}, uploads: {uploads: [{}, {}, {}]}, '/day/speed': SPEED, '/day/add-key': {key: null},
    limits: {resets: 0, account: [{what: 'days', used: 90, max: 100}], network: []}}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); setToken(null) })

it('begins with a short list that says how things are', async () => {
  render(sheet())
  await screen.findByText('Anna')
  await waitFor(() => expect(row('days').textContent).toBe('Your ski days3'))
  expect([row('speed').textContent, row('limits').textContent, row('signIn').textContent]).toEqual(['Your speedOn', 'Limits todayAlmost reached', 'Sign-in and account'])
  expect(screen.queryByText('me-1')).toBeNull()
  expect(screen.queryByTestId('account-row-reports')).toBeNull()
  fireEvent.click(row('days'))
  expect(days).toHaveBeenCalled()
})
it('goes back from a page with the arrow, Escape and the phone\'s Back; Done closes', async () => {
  render(sheet())
  await screen.findByText('Anna')
  const leave = [
    () => fireEvent.click(screen.getByRole('button', {name: 'Back'})),
    () => fireEvent.keyDown(window, {key: 'Escape'}),
    () => act(() => { history.back() }),
  ]
  for (const back of leave) {
    fireEvent.click(row('signIn'))
    expect(heading()).toBe('Sign-in and account')
    screen.getByText('me-1')
    await act(async () => { await Promise.resolve() })
    back()
    await waitFor(() => expect(heading()).toBe('Account'))
    expect(close).not.toHaveBeenCalled()
  }
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  act(() => { history.back() })
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  fireEvent.click(row('limits'))
  fireEvent.click(screen.getByRole('button', {name: 'Done'}))
  expect(close).toHaveBeenCalledTimes(2)
})
it('opens on the list again after it was closed on a page', async () => {
  const {rerender} = render(sheet())
  fireEvent.click(row('signIn'))
  rerender(sheet('t', false, false))
  rerender(sheet())
  expect(heading()).toBe('Account')
})
it('shows on the list what was changed on a page', async () => {
  render(sheet())
  await waitFor(() => expect(row('speed').textContent).toContain('On'))
  fireEvent.click(row('speed'))
  fireEvent.click(screen.getByRole('switch'))
  await screen.findByText(/deleted from the server/)
  fireEvent.click(screen.getByRole('button', {name: 'Back'}))
  expect(row('speed').textContent).toBe('Your speedOff')
})
it('says when a page did not load, and tries again', async () => {
  const kept = net.answers.limits
  delete net.answers.limits
  render(sheet())
  fireEvent.click(row('limits'))
  await screen.findByRole('alert')
  net.answers.limits = kept
  fireEvent.click(screen.getByRole('button', {name: 'Try again'}))
  await screen.findByText('90 of 100')
})
it('shows nothing of the account before to somebody else', async () => {
  const {rerender} = render(sheet())
  await waitFor(() => expect(row('days').textContent).toContain('3'))
  net.answers = {me: {id: 'me-2', owner: false, passkeys: 1, google: true, name: null}}
  setToken('t2')
  rerender(sheet('t2'))
  expect([row('days').textContent, row('speed').textContent]).toEqual(['Your ski days', 'Your speed'])
  await screen.findByText('Add your name')
})
it('has no name row with a server from before names', async () => {
  net.answers.me = {id: 'old', owner: false}
  setToken('t3')
  render(sheet('t3'))
  await waitFor(() => expect(screen.queryByTestId('account-name-row')).toBeNull())
})
it('counts for the owner what is wrong', async () => {
  Object.assign(net.answers, {build: {state: 'failed', started: null, finished: null}, backup: {set_up: true, copies: ['2026-01-01T03:00:00Z']}, room: {count: 1, max: 10}})
  render(sheet('t', true))
  await waitFor(() => expect(row('site').textContent).toBe('Map and backups2 problems'))
  expect(row('studio').getAttribute('href')).toBe('/studio/')
  fireEvent.click(row('reports'))
  expect(reports).toHaveBeenCalled()
})
it('has the same sections beside each other on a laptop', async () => {
  const noop = () => {}
  const onTab = vi.fn()
  const win = (tab: string) => (
    <LangProvider><AccountWindow open onClose={close} session={{token: getToken(), signedIn: true, owner: true, reportCount: 2, signOut: async () => {}}} tab={tab} onTab={onTab} onSignedIn={noop}
      onNeedSignIn={noop} onShowDay={noop} resorts={{}} reportsTrack={{showingId: null, failedId: null, onShow: noop, onStop: noop}}/></LangProvider>)
  const {rerender} = render(win('profile'))
  await screen.findByLabelText('Your name')
  expect(screen.getAllByRole('tab').map(x => x.textContent)).toEqual(['Profile', 'Your ski days3', 'iPhone shortcut', 'Limits today', 'Sign-in and account', 'Reports2', 'Map and backups', 'Snow model'])
  screen.getByRole('img', {name: 'Almost reached'})
  screen.getByText('20 km/h')
  fireEvent.click(screen.getByRole('tab', {name: 'Sign-in and account'}))
  expect(onTab).toHaveBeenCalledWith('signIn')
  rerender(win('signIn'))
  await screen.findByText('me-1')
  expect(screen.getAllByRole('heading', {level: 3})[0].textContent).toBe('Sign-in and account')
})

import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {GateView} from './StudioApp'

const gate = (p: {state: 'signed_out' | 'not_staff' | 'failed'; accountId?: string}) => renderToStaticMarkup(
  <LangProvider><GateView state={p.state} accountId={p.accountId ?? ''} problem={null} busy={false}
    onSignIn={() => {}} onCreate={() => {}}/></LangProvider>)

it('shows a non-editor their account id', () => {
  const h = gate({state: 'not_staff', accountId: 'abc123'})
  expect(h).toContain('Send this account ID to the site owner'); expect(h).toContain('abc123')
})
it('offers sign-in when signed out', () => {
  const h = gate({state: 'signed_out'})
  expect(h).toContain('Continue with a passkey'); expect(h).toContain('We keep a random account number')
})
it('offers a retry when loading failed', () => {
  const h = gate({state: 'failed'})
  expect(h).toContain('The studio did not load.'); expect(h).toContain('Try again')
})

import {afterEach, vi} from 'vitest'
import {loadAll} from './StudioApp'

afterEach(() => vi.unstubAllGlobals())
const stub = (resortsStatus: number) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (url.includes('/day/me')) return new Response(JSON.stringify({id: 'a', owner: true}))
  if (url.includes('/studio/resorts')) return new Response('{}', {status: resortsStatus})
  if (url.includes('latest.json')) return new Response(JSON.stringify({version: 'v', tracks: 't', descents: 'd', glyphs: 'g', sprite: 's', built: 'b'}))
  return new Response(JSON.stringify({decisions: [], reported: [], resorts: []}))
}))

it('goes back to sign-in when a studio call says the token expired', async () => {
  for (const status of [401, 403]) { stub(status); expect(await loadAll('t')).toEqual({phase: 'signed_out'}) }
})
it('keeps other failures as a failed load', async () => {
  stub(500); expect(await loadAll('t')).toEqual({phase: 'failed'})
})

import {reloadLive} from './StudioApp'
it('refetches the decisions along with the counts and reports after a change', async () => {
  const seen: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    seen.push(url)
    if (url.includes('/studio/resorts')) return new Response(JSON.stringify({resorts: [], role: 'owner'}))
    if (url.includes('/studio/decisions')) return new Response(JSON.stringify({decisions: [{id: 'd1'}]}))
    return new Response(JSON.stringify({reported: []}))
  }))
  const r = await reloadLive('tok')
  expect(r).not.toBeNull(); expect(r!.decisions).toEqual([{id: 'd1'}])
  expect(seen.some(u => u.includes('/studio/decisions'))).toBe(true)
})

describe('the studio sign-out', () => {
  it('takes this device off both kinds of notification, then logs out', async () => {
    vi.stubEnv('VITE_DAY_URL', 'https://day.example')
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url).replace('https://day.example', '')}`)
      return new Response(null, {status: 204})
    }))
    const sub = {endpoint: 'https://fcm.googleapis.com/x', unsubscribe: async () => { calls.push('unsubscribe'); return true }}
    vi.stubGlobal('navigator', {language: 'en', serviceWorker: {getRegistration: async () => ({pushManager: {getSubscription: async () => sub}})}})
    vi.resetModules()
    const {endSession} = await import('./StudioApp')
    await endSession('t')
    expect(calls).toEqual(['DELETE /day/push/day', 'DELETE /day/push', 'unsubscribe', 'POST /day/logout'])
    vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules()
  })
})

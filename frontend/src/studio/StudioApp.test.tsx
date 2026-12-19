import {expect, it} from 'vitest'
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

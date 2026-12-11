import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
import {AccountBody, accountRowValue} from './AccountSheet'

const noop = () => {}
const body = (o: {id?: string | null; owner?: boolean; reportCount?: number}) => renderToStaticMarkup(
    <LangProvider><AccountBody id={o.id !== undefined ? o.id : 'AbCdEfGhIjKlMnOpQrStUv'} owner={o.owner ?? false} reportCount={o.reportCount ?? 0}
                               onReports={noop} onYourDays={noop} confirming={false} onSignOut={noop} onAsk={noop} onConfirm={noop} onCancel={noop}/></LangProvider>)

describe('AccountBody', () => {
    it('shows the whole account id with a Copy button, for DAY_OWNERS', () => {
        const h = body({})
        expect(h).toContain('AbCdEfGhIjKlMnOpQrStUv')
        expect(h).toContain('data-testid="account-copy"')
    })
    it('gives an owner a Reports to review row with the waiting count', () => {
        const h = body({owner: true, reportCount: 4})
        expect(h).toContain('data-testid="account-reports"')
        expect(h).toContain('>4<')
    })
    it('gives an owner with a session the build and notification rows, and a visitor none', () => {
        const withToken = (owner: boolean) => renderToStaticMarkup(
            <LangProvider><AccountBody id="x" owner={owner} token="t" reportCount={0} onReports={noop} onYourDays={noop} confirming={false}
                                       onSignOut={noop} onAsk={noop} onConfirm={noop} onCancel={noop}/></LangProvider>)
        expect(withToken(true)).toContain('data-testid="owner-build"')
        expect(withToken(false)).not.toContain('owner-build')
    })
    it('has no reports row for a visitor', () => {
        expect(body({owner: false})).not.toContain('account-reports')
    })
    it('opens your days, signs out and deletes the account', () => {
        const h = body({})
        expect(h).toContain('data-testid="account-days"')
        expect(h).toContain(STRINGS.en['day.signOut'])
        expect(h).toContain(STRINGS.en['day.deleteAccount'])
    })
    it('waits for the id without showing a Copy button', () => {
        expect(body({id: null})).not.toContain('account-copy')
    })
})

describe('accountRowValue', () => {
    it('says owner, signed in, or sign in', () => {
        const t = (k: string) => STRINGS.en[k as keyof typeof STRINGS.en]
        expect(accountRowValue({signedIn: true, owner: true}, t)).toBe('Owner')
        expect(accountRowValue({signedIn: true, owner: false}, t)).toBe('Signed in')
        expect(accountRowValue({signedIn: false, owner: false}, t)).toBe('Sign in')
    })
})

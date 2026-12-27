import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'
import {readProjectFile} from '../testSupport'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
import AccountSheet, {AccountBody, accountRowValue, finishLink, linkError, type Methods} from './AccountSheet'

const noop = () => {}
const body = (o: {id?: string | null; owner?: boolean; reportCount?: number; methods?: Methods | null; slot?: boolean}) => renderToStaticMarkup(
    <LangProvider><AccountBody id={o.id !== undefined ? o.id : 'AbCdEfGhIjKlMnOpQrStUv'} owner={o.owner ?? false} reportCount={o.reportCount ?? 0}
                               onReports={noop} onYourDays={noop} confirming={false} onSignOut={noop} onAsk={noop} onConfirm={noop} onCancel={noop}
                               methods={o.methods} googleSlot={o.slot ? {current: null} : null}/></LangProvider>)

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
    it('tells the owner on the Map update row that automatic updates are paused', () => {
        const h = renderToStaticMarkup(
            <LangProvider><AccountBody id="x" owner token="t" paused reportCount={0} onReports={noop} onYourDays={noop} confirming={false}
                                       onSignOut={noop} onAsk={noop} onConfirm={noop} onCancel={noop}/></LangProvider>)
        expect(h).toContain('Automatic updates are paused. This button starts them again.')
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

describe('sign-in methods', () => {
    const en = STRINGS.en
    it('shows nothing until the methods are known', () => {
        expect(body({})).not.toContain(en['account.methods'])
    })
    it('with Google linked and no passkey: both passkey rows, Google as linked, no Google button', () => {
        const h = body({methods: {passkeys: 0, google: true}, slot: true})
        expect(h).toContain(en['account.addPasskey'])
        expect(h).toContain(en['account.usePasskey'])
        expect(h).toContain('Passkeys: 0')
        expect(h).toContain(en['account.googleLinked'])
        expect(h).not.toContain('account-google-slot')
    })
    it('with a passkey and no Google: the Google button host', () => {
        const h = body({methods: {passkeys: 1, google: false}, slot: true})
        expect(h).toContain('Passkeys: 1')
        expect(h).toContain('data-testid="account-google-slot"')
        expect(h).not.toContain(en['account.googleLinked'])
    })
    it('has no Google row when Google sign-in is not configured', () => {
        const h = body({methods: {passkeys: 1, google: false}, slot: false})
        expect(h).not.toContain('account-google-slot')
        expect(h).not.toContain(en['account.googleLinked'])
    })
})

describe('order', () => {
    it('begins with the ski days, then the speed; what is set up once comes after', () => {
        const src = readProjectFile('src/components/AccountSheet.tsx');
        for (const part of [src.slice(src.indexOf('export function AccountBody'), src.indexOf('export function ProfileTab')), src.slice(src.indexOf('export function ProfileTab'))]) {
            const at = ["ListGroup label={t('day.mine')}", '<MySpeedGroup', '<ShortcutKey', '<SignInMethods', '<LimitsGroup', '<AccountIdCard'].map(s => part.indexOf(s));
            expect(at.every(i => i > 0)).toBe(true);
            expect(at).toEqual([...at].sort((a, b) => a - b));
        }
    });
});

describe('finishLink', () => {
    it('stores the returned token before the sheet reloads, and reports a merge', () => {
        const calls: string[] = []
        const o = finishLink({ok: true, token: 'new', merged: true}, {setToken: t => calls.push(`set ${t}`), reload: () => calls.push('reload')})
        expect(calls).toEqual(['set new', 'reload'])
        expect(o).toEqual({error: 'none', merged: true})
    })
    it('changes nothing on a failure and names the problem', () => {
        const calls: string[] = []
        const deps = {setToken: () => calls.push('set'), reload: () => calls.push('reload')}
        expect(finishLink({ok: false, code: 'staff_account'}, deps)).toEqual({error: 'staff', merged: false})
        expect(calls).toEqual([])
    })
    it('maps codes: dismissed is silent, the rest are named', () => {
        expect(linkError('cancelled')).toBe('none')
        expect(linkError('staff_account')).toBe('staff')
        expect(linkError('google_already_linked')).toBe('google_taken')
        expect(linkError('offline')).toBe('link')
        expect(linkError('unsupported')).toBe('unsupported')
        expect(linkError('sign_in')).toBe('sign_in')
        expect(linkError('credential_exists')).toBe('link')
        expect(linkError('fresh_sign_in')).toBe('fresh')
    })
})

describe('fresh sign-in message', () => {
    it('is said in both languages', () => {
        expect(STRINGS.en['account.freshSignIn']).toBe('For this, sign out, sign in again and try within 10 minutes.')
        expect(STRINGS.hu['account.freshSignIn']).toBe('Ehhez jelentkezz ki, majd be újra, és 10 percen belül próbáld meg.')
    })
})

describe('AccountSheet on a phone', () => {
    const sheet = (owner: boolean) => renderToStaticMarkup(
        <LangProvider><AccountSheet open onClose={noop} token="t" owner={owner} reportCount={3} onReports={noop} onYourDays={noop} onSignOut={async () => {}}/></LangProvider>)
    it('is a full-screen sheet with a Done button and the danger zone', () => {
        const h = sheet(false)
        expect(h).toContain(STRINGS.en['sheet.done'])
        expect(h).toContain(STRINGS.en['account.danger'])
    })
    it('gives an owner a Reports row and a plain user none', () => {
        expect(sheet(true)).toContain('data-testid="account-reports"')
        expect(sheet(false)).not.toContain('account-reports')
    })
})

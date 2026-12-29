import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'

import {AccountIdCard, SignInMethods} from './AccountPages'
import {accountRowValue, finishLink, linkError, type Methods} from './AccountSheet'

const noop = () => {}
const methodsOf = (methods: Methods, slot = true) => renderToStaticMarkup(<LangProvider><SignInMethods methods={methods} busy={false} googleSlot={slot ? {current: null} : null} onAddPasskey={noop} onUsePasskey={noop}/></LangProvider>)

describe('the account id', () => {
    const card = (id: string | null) => renderToStaticMarkup(<LangProvider><AccountIdCard id={id}/></LangProvider>)
    it('is shown whole with a Copy button, for DAY_OWNERS', () => {
        expect(card('AbCdEfGhIjKlMnOpQrStUv')).toContain('AbCdEfGhIjKlMnOpQrStUv')
        expect(card('AbCdEfGhIjKlMnOpQrStUv')).toContain('data-testid="account-copy"')
    })
    it('has no Copy button while it loads', () => expect(card(null)).not.toContain('account-copy'))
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
    it('with Google linked and no passkey: both passkey rows, Google as linked, no Google button', () => {
        const h = methodsOf({passkeys: 0, google: true})
        expect(h).toContain(en['account.addPasskey'])
        expect(h).toContain(en['account.usePasskey'])
        expect(h).toContain('Passkeys: 0')
        expect(h).toContain(en['account.googleLinked'])
        expect(h).not.toContain('account-google-slot')
    })
    it('with a passkey and no Google: the Google button host', () => {
        const h = methodsOf({passkeys: 1, google: false})
        expect(h).toContain('Passkeys: 1')
        expect(h).toContain('data-testid="account-google-slot"')
        expect(h).not.toContain(en['account.googleLinked'])
    })
    it('has no Google row when Google sign-in is not configured', () => {
        const h = methodsOf({passkeys: 1, google: false}, false)
        expect(h).not.toContain('account-google-slot')
        expect(h).not.toContain(en['account.googleLinked'])
    })
})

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

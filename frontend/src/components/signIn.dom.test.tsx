// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import type {MyUpload} from '../day/client'

const auth = vi.hoisted(() => ({passkeyLogin: vi.fn(), passkeyRegister: vi.fn()}))
vi.mock('../day/auth', async orig => ({...await orig<object>(), ...auth}))
const api = vi.hoisted(() => ({me: vi.fn(), myPasskeys: vi.fn(), removePasskey: vi.fn(), logoutOthers: vi.fn()}))
vi.mock('../day/client', async orig => ({...await orig<object>(), ...api}))

import {SignInBody} from './SignInSheet'
import {DangerZone, SignInPage} from './AccountPages'
import {useAccountState} from './AccountSheet'
import {DayTiles} from './DayTiles'

const en = STRINGS.en
const ui = (node: React.ReactNode) => render(<LangProvider>{node}</LangProvider>)
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}); vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('signing in with a passkey', () => {
    it('keeps Continue in its place when the prompt is closed, and says what to do', async () => {
        auth.passkeyLogin.mockResolvedValue({ok: false, code: 'cancelled'})
        ui(<SignInBody onSignedIn={() => {}}/>)
        const main = screen.getByRole('button', {name: en['day.signIn.passkey']})
        fireEvent.click(main)
        await screen.findByText(en['day.signIn.cancelled'])
        expect(screen.getByRole('button', {name: en['day.signIn.passkey']})).toBe(main)
        fireEvent.click(main)
        await waitFor(() => expect(auth.passkeyLogin).toHaveBeenCalledTimes(2))
        expect(auth.passkeyRegister).not.toHaveBeenCalled()
    })
})

describe('the passkeys of an account', () => {
    function Profile() {
        const a = useAccountState({open: true, token: 't', signInPage: true, onClose: () => {}})
        return <SignInPage a={a}/>
    }
    const two = [{id: 'k1', added: null}, {id: 'k2', added: '2026-12-01'}]
    beforeEach(() => {
        api.me.mockResolvedValue({ok: true, data: {id: 'me', owner: false, passkeys: 2, google: false}})
        api.myPasskeys.mockResolvedValue({ok: true, data: {passkeys: two}})
    })
    it('lists them, and removes one after a question', async () => {
        api.removePasskey.mockResolvedValue({ok: true, data: undefined})
        ui(<Profile/>)
        fireEvent.click((await screen.findAllByRole('button', {name: en['account.passkeyRemove']}))[1])
        expect(api.removePasskey).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', {name: en['account.passkeyRemoveYes']}))
        await waitFor(() => expect(api.removePasskey).toHaveBeenCalledWith('k2', 't'))
    })
    it('asks for a new sign-in when the last one is too old', async () => {
        api.removePasskey.mockResolvedValue({ok: false, status: 403, code: 'fresh_sign_in'})
        ui(<Profile/>)
        fireEvent.click((await screen.findAllByRole('button', {name: en['account.passkeyRemove']}))[0])
        fireEvent.click(screen.getByRole('button', {name: en['account.passkeyRemoveYes']}))
        await screen.findByText(en['account.freshSignIn'])
    })
    it('does not offer to remove the only way in', async () => {
        api.myPasskeys.mockResolvedValue({ok: true, data: {passkeys: two.slice(1)}})
        ui(<Profile/>)
        await screen.findByTestId('account-passkey')
        expect(screen.queryByRole('button', {name: en['account.passkeyRemove']})).toBeNull()
    })
    it('signs the other devices out and says so', async () => {
        api.logoutOthers.mockResolvedValue({ok: true, data: undefined})
        ui(<Profile/>)
        fireEvent.click(await screen.findByTestId('account-sign-out-others'))
        await screen.findByText(en['account.signedOutOthers'])
    })
})

describe('deleting the account', () => {
    it('brings the question into view and moves the focus to it', () => {
        const into = vi.fn()
        Element.prototype.scrollIntoView = into
        ui(<DangerZone confirming onAsk={() => {}} onConfirm={() => {}} onCancel={() => {}}/>)
        expect(into).toHaveBeenCalledWith({block: 'nearest'})
        expect(document.activeElement?.textContent).toContain(en['day.deleteAccountConfirm'])
    })
})

describe('a day tile', () => {
    const day: MyUpload = {id: 'a', added: '2026-12-01', season: '2026-27', parts: 3, resort: 'Kaprun', km: 12, status: 'hidden', reported: true, sketch: []}
    const noop = () => {}
    const tile = (d: MyUpload, o: {menuId?: string; confirmId?: string}) =>
        ui(<DayTiles days={[d]} total={1} menuId={o.menuId ?? null} confirmId={o.confirmId ?? null} onShow={noop} onMenu={noop} onHide={noop} onAsk={noop} onDelete={noop} onCancel={noop}/>)
    it('says why a reported day is off the map and does not offer to put it back', () => {
        tile(day, {menuId: 'a'})
        expect(screen.getByTestId('day-tile-pill').textContent).toBe(en['day.status.reported'])
        screen.getByText(en['day.reportedNote'])
        expect(screen.getAllByRole('menuitem').map(m => m.textContent)).toEqual([en['day.delete']])
    })
    it('offers a day the person hid themselves again', () => {
        tile({...day, reported: false}, {menuId: 'a'})
        expect(screen.getAllByRole('menuitem').map(m => m.textContent)).toEqual([en['day.showAgain'], en['day.delete']])
    })
    it('moves the focus to the delete question', () => {
        tile(day, {confirmId: 'a'})
        expect(document.activeElement?.textContent).toContain(en['day.deleteConfirm'])
    })
})

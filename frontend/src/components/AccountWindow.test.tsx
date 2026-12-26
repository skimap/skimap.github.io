import type {ReactNode} from 'react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

import AccountWindow, {ReportsDock, accountTabs, windowTabs, reportsTarget, resolveTab, signOutAndClose, ProfileTab, type WindowSession} from './AccountWindow'
import type {AccountState} from './AccountSheet'

const en = STRINGS.en
const noop = () => {}
const render = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>) } finally { vi.unstubAllGlobals() } }

const TRACK = {showingId: null, failedId: null, onShow: noop, onStop: noop}
const session = (o: Partial<WindowSession> = {}): WindowSession => ({token: 't', signedIn: true, owner: false, reportCount: 0, signOut: async () => {}, ...o})
const win = (o: Partial<WindowSession> = {}, tab = 'profile') => render(
    <AccountWindow open onClose={noop} session={session(o)} tab={tab} onTab={noop} onSignedIn={noop} onAddDay={noop} onNeedSignIn={noop} onShowDay={noop} resorts={{}} reportsTrack={TRACK}/>)

describe('AccountWindow signed out', () => {
    const h = win({token: null, signedIn: false})
    it('shows the sign-in content and no tabs', () => {
        expect(h).toContain(en['day.signIn.passkey'])
        expect(h).not.toContain('role="tablist"')
        expect(h).toContain(en['day.signIn.kept'])
    })
})

describe('AccountWindow tabs', () => {
    it('gives an owner Reports to check with the waiting count', () => {
        const h = win({owner: true, reportCount: 4})
        expect(h).toContain(en['account.tab.reports'])
        expect(h).toMatch(/data-testid="account-window-tab-reports-count"[^>]*>4</)
    })
    it('gives a plain user neither Reports nor Studio', () => {
        const h = win()
        expect(h).not.toContain(en['account.tab.reports'])
        expect(h).not.toContain('/studio/')
        expect(h).toContain(en['account.tab.profile'])
        expect(h).toContain(en['day.mine'])
    })
    it('gives an editor Studio, as a link that opens in a new tab, once the account answers', () => {
        const tabs = windowTabs(session(), {editor: true} as AccountState, k => en[k])
        expect(tabs.find(x => x.id === 'studio')).toMatchObject({href: '/studio/'})
        expect(windowTabs(session(), {editor: false} as AccountState, k => en[k]).map(x => x.id)).not.toContain('studio')
        expect(win()).not.toContain('/studio/') // before /day/me answers
    })
    it('gives an owner Studio too', () => {
        expect(accountTabs({owner: true, editor: false, reportCount: 0}, k => en[k]).map(t => t.id)).toEqual(['profile', 'days', 'reports', 'studio'])
    })
    it('has Sign out in the tab column, not as a tab', () => {
        const h = win()
        expect(h).toContain('data-testid="account-signout"')
        expect(h).toContain(en['day.signOut'])
        expect(accountTabs({owner: true, editor: true, reportCount: 1}, k => en[k]).map(t => t.id)).not.toContain('signout')
    })
    it('falls back to Profile when the wanted tab is not available', () => {
        const tabs = accountTabs({owner: false, editor: false, reportCount: 0}, k => en[k])
        expect(resolveTab('reports', tabs)).toBe('profile')
        expect(resolveTab('studio', tabs)).toBe('profile')
        expect(resolveTab('days', tabs)).toBe('days')
    })
})

describe('tab bodies', () => {
    it('shows the reports list on the reports tab', () => {
        expect(win({owner: true, reportCount: 2}, 'reports')).toContain('data-testid="reports-sheet"')
    })
    it('shows the ski days body on the days tab: the drop zone, then the days', () => {
        const h = win({}, 'days')
        expect(h).toContain('data-testid="account-days-tab"')
        expect(h).toContain('data-testid="day-drop"')
        expect(h).toContain(en['day.drop'])
        expect(h).not.toContain('data-testid="account-days-open"')
    })
    it('shows the profile cards on the profile tab', () => {
        const h = win()
        expect(h).toContain(en['account.id'])
        expect(h).toContain(en['account.danger'])
        expect(h).toContain(en['day.deleteAccount'])
        expect(h).toContain('data-testid="account-add-day"')
        expect(h).toContain('data-testid="account-see-all"')
    })
})

describe('ProfileTab', () => {
    const state = (o: Partial<AccountState> = {}): AccountState => ({
        id: 'AbCdEfGhIjKlMnOpQrStUv', methods: {passkeys: 2, google: true}, confirming: false, setConfirming: noop, error: null, merged: false,
        linking: false, editor: false, slot: {current: null}, showGoogle: false, addPasskey: noop, usePasskey: noop, keys: null, note: null, reloads: 0, dropPasskey: noop, signOutOthers: noop, erase: noop, ...o})
    const profile = (a: AccountState) => render(<ProfileTab a={a} onAddDay={noop} onSeeAll={noop}/>)
    it('shows the sign-in methods, the id with Copy and the danger zone', () => {
        const h = profile(state())
        expect(h).toContain('Passkeys: 2')
        expect(h).toContain(en['account.googleLinked'])
        expect(h).toContain(en['account.addPasskey'])
        expect(h).toContain('AbCdEfGhIjKlMnOpQrStUv')
        expect(h).toContain('data-testid="account-copy"')
        expect(h).toContain(en['account.danger'])
    })
    it('asks before deleting the account', () => {
        const h = profile(state({confirming: true}))
        expect(h).toContain(en['day.deleteAccountConfirm'])
        expect(h).toContain(en['day.deleteAccountYes'])
    })
})

describe('Sign out', () => {
    it('signs out and closes the window', async () => {
        const calls: string[] = []
        await signOutAndClose({signOut: async () => { calls.push('signOut') }}, () => calls.push('close'))
        expect(calls.sort()).toEqual(['close', 'signOut'])
    })
})

describe('?review=1 and the reports paths', () => {
    it('open the account window on the reports tab on a wide screen', () => {
        expect(reportsTarget(true)).toEqual({sheet: 'account', tab: 'reports'})
    })
    it('keep the reports sheet on a phone', () => {
        expect(reportsTarget(false)).toEqual({sheet: 'reports'})
    })
})

describe('strings', () => {
    it('are said in both languages', () => {
        for (const k of ['account.tab.profile', 'account.tab.reports', 'account.tab.studio', 'account.danger', 'account.seeAll'] as const) {
            expect(STRINGS.hu[k], k).toBeTruthy()
            expect(STRINGS.en[k], k).toBeTruthy()
        }
        expect(STRINGS.en['account.tab.studio']).toBe('Studio ↗')
    })
})

describe('ReportsDock', () => {
    const dock = (open = true) => render(<ReportsDock open={open} width={420} token="t" track={TRACK} onUndock={noop} onClose={noop}/>)
    it('is a right-hand panel titled Reports to check, with no scrim', () => {
        const h = dock()
        expect(h).toContain('role="dialog"')
        expect(h).toContain(`aria-label="${en['account.tab.reports']}"`)
        expect(h).toContain('right-0')
        expect(h).toContain('width:420px')
        expect(h).toContain('data-testid="reports-sheet"')
        expect(h).not.toContain('scrim')
        expect(h).not.toContain('aria-modal')
    })
    it('has a labelled button back to the full window next to Close', () => {
        const h = dock()
        expect(h).toContain(`aria-label="${en['reports.undock']}"`)
        expect(h).toContain('data-testid="reports-undock"')
        expect(h).toContain('aria-label="Close"')
        expect(en['reports.undock']).toBe('Back to the full window')
    })
    it('renders nothing when closed', () => expect(dock(false)).toBe(''))
})

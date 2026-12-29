import type {ReactNode} from 'react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

import {DangerZone} from './AccountPages'
import type {AccountSection} from './accountSections'
import {signOutAndClose} from './AccountSheet'
import AccountWindow, {ReportsDock, accountTabs, reportsTarget, resolveTab, type WindowSession} from './AccountWindow'

const en = STRINGS.en
const noop = () => {}
const render = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>) } finally { vi.unstubAllGlobals() } }

const TRACK = {showingId: null, failedId: null, onShow: noop, onStop: noop}
const session = (o: Partial<WindowSession> = {}): WindowSession => ({token: 't', signedIn: true, owner: false, reportCount: 0, signOut: async () => {}, ...o})
const win = (o: Partial<WindowSession> = {}, tab = 'profile') => render(
    <AccountWindow open onClose={noop} session={session(o)} tab={tab} onTab={noop} onSignedIn={noop} onNeedSignIn={noop} onShowDay={noop} resorts={{}} reportsTrack={TRACK}/>)

describe('AccountWindow signed out', () => {
    const h = win({token: null, signedIn: false})
    it('shows the sign-in content and no tabs', () => {
        expect(h).toContain(en['day.signIn.passkey'])
        expect(h).not.toContain('role="tablist"')
        expect(h).toContain(en['day.signIn.kept'])
    })
})

describe('AccountWindow tabs', () => {
    const section = (o: Partial<AccountSection>): AccountSection => ({id: 'days', group: 'own', icon: null, title: 'T', ...o})
    const tabs = accountTabs([section({value: '3'}), section({id: 'speed', value: 'On', minor: true}), section({id: 'shortcut', value: 'On', minor: true}), section({id: 'limits', value: 'Reached', tone: 'bad'}),
        section({id: 'reports', group: 'site'}), section({id: 'studio', group: 'site', href: '/studio/'})], k => en[k])
    it('begin with the profile, which has the speed too', () => {
        expect(tabs.map(x => x.id)).toEqual(['profile', 'days', 'shortcut', 'limits', 'reports', 'studio'])
        expect(tabs.map(x => x.group)).toEqual([undefined, undefined, undefined, undefined, en['account.ownerSection'], en['account.ownerSection']])
    })
    it('note what counts: a number as it is, a limit as a dot', () => {
        expect(tabs.map(x => x.note?.text)).toEqual([undefined, '3', undefined, 'Reached', undefined, undefined])
        expect(tabs[3].note).toMatchObject({dot: true, tone: 'bad'})
    })
    it('gives an owner the reports with their count, and a plain user neither them nor Studio', () => {
        expect(win({owner: true, reportCount: 4})).toMatch(/data-testid="account-window-tab-reports-note"[^>]*>4</)
        expect(win()).not.toContain('account-window-tab-reports')
        expect(win()).not.toContain('/studio/')
    })
    it('has Sign out in the tab column, not as a tab', () => {
        const h = win()
        expect(h).toContain('data-testid="account-signout"')
        expect(h).toContain(en['day.signOut'])
        expect(tabs.map(x => x.id)).not.toContain('signout')
    })
    it('falls back to Profile when the wanted tab is not available', () => {
        expect(resolveTab('site', tabs)).toBe('profile')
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
    it('shows the id and how to delete the account on the sign-in tab', () => {
        const h = win({}, 'signIn')
        expect(h).toContain(en['account.id'])
        expect(h).toContain(en['day.deleteAccount'])
    })
})

describe('deleting the account', () => {
    it('is asked first', () => {
        const h = render(<DangerZone confirming onAsk={noop} onConfirm={noop} onCancel={noop}/>)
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

describe('ReportsDock', () => {
    const dock = (open = true) => render(<ReportsDock open={open} width={420} token="t" track={TRACK} onUndock={noop} onClose={noop}/>)
    it('is a right-hand panel titled Reports, with no scrim', () => {
        const h = dock()
        expect(h).toContain('role="dialog"')
        expect(h).toContain(`aria-label="${en['account.reports']}"`)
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

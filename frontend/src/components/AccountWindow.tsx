import type maplibregl from 'maplibre-gl'
import type {MyUpload} from '../day/client'
import {useLang, type StringKey} from '../i18n'
import Modal, {type ModalTab} from '../ui/Modal'
import {shortcutUrl} from '../day/shortcut'
import {isIos} from '../offline/install'
import {ProfilePage, SectionPage} from './AccountPages'
import {accountSections, type AccountSection, type SectionId} from './accountSections'
import {signOutAndClose, useAccountState} from './AccountSheet'
import {useAccountStatus} from './accountStatus'
import {stillPaused} from './OwnerTools'
import {DaysPanel} from './DaySheet'
import {ReportsPanel, type ReportsTrack} from './ReportsSheet'
import SidePanel from '../ui/SidePanel'
import {IconButton} from '../ui/Button'
import {ExpandIcon, PersonIcon, SignOutIcon} from '../ui/icons'
import {SignInBody} from './SignInSheet'

/** The sections, and the person's name with what belongs to it. */
export type AccountTab = 'profile' | SectionId

/** What the window needs to know about the person. */
export interface WindowSession {
    token: string | null;
    signedIn: boolean;
    owner: boolean;
    reportCount: number;
    signOut: () => Promise<void>;
}

/** The window's tabs, in the order of the phone's rows. The speed is on the first one. */
export function accountTabs(sections: AccountSection[], t: (k: StringKey) => string): ModalTab[] {
    return [{id: 'profile', label: t('account.tab.profile'), icon: <PersonIcon/>},
        ...sections.filter(s => s.id !== 'speed').map(({id, title, icon, group, value, tone, minor, href}): ModalTab => ({
            id, label: title, icon, href,
            group: group === 'site' ? t('account.ownerSection') : undefined,
            note: value && !minor ? {text: value, tone, dot: tone !== undefined && id === 'limits'} : undefined,
        }))];
}

/** The wanted tab if this person has it (and it opens in the window), otherwise Profile. */
export function resolveTab(tab: string, tabs: ModalTab[]): string {
    return tabs.some(x => x.id === tab && !x.href) ? tab : 'profile';
}

/** Where the owner's reports open: a tab of the account window on a wide screen, the reports sheet on a phone. */
export function reportsTarget(wide: boolean): {sheet: 'account'; tab: 'reports'} | {sheet: 'reports'} {
    return wide ? {sheet: 'account', tab: 'reports'} : {sheet: 'reports'};
}

interface Props {
    open: boolean;
    onClose: () => void;
    session: WindowSession;
    tab: string;
    onTab: (tab: AccountTab) => void;
    /** Signing in from inside the window: it stays open, on the same tab. */
    onSignedIn: () => void;
    /** The days tab asks for a sign-in when a batch needs one (the account window itself shows it). */
    onNeedSignIn: () => void;
    /** A day tile was chosen: the window closes and the day is drawn on the map. */
    onShowDay: (day: MyUpload) => void;
    /** All their ski areas on the map: the window closes for it. */
    onAreas?: (days: MyUpload[]) => void;
    /** A day being added is drawn on the map (true) or gone from it. */
    onDayDrawn?: (drawn: boolean) => void;
    /** Ski areas by name, as [lat, lon], to name the days being added. */
    resorts: Record<string, [number, number]>;
    /** The live map says automatic builds are paused (shown to owners). */
    paused?: boolean;
    areasUrl?: string;
    statusUrl?: string;
    map?: maplibregl.Map | null;
    /** The map's shared track view, for Show on the Reports tab. */
    reportsTrack: ReportsTrack;
}

/** The account as a window from 640 px. Signed out it holds the sign-in; signed in, the tabs. */
export default function AccountWindow({open, onClose, session, tab, onTab, onSignedIn, onNeedSignIn, onShowDay, onAreas, onDayDrawn, resorts, paused = false, areasUrl, statusUrl, map = null, reportsTrack}: Props) {
    const {t} = useLang();
    const {token, owner, reportCount} = session;
    const here = open && session.signedIn;
    const account = useAccountState({open: here, token, signInPage: tab === 'signIn', onClose});
    const status = useAccountStatus({open: here, token, owner, reloads: account.reloads, onSite: tab === 'site'});
    if (!session.signedIn) {
        return (
            <Modal open={open} onClose={onClose} title={t('account.signIn')} testId="account-window">
                <div className="max-w-[420px] mx-auto"><SignInBody onSignedIn={onSignedIn}/></div>
            </Modal>
        );
    }
    const tabs = accountTabs(accountSections({status, owner, editor: account.editor, reportCount, paused: stillPaused(paused), ios: isIos(navigator), shortcut: shortcutUrl(), now: new Date()}, t), t);
    const active = resolveTab(tab, tabs) as AccountTab;
    const wide = active === 'days' || active === 'reports';
    return (
        <Modal open={open} onClose={onClose} title={t('account.title')} testId="account-window" tabs={tabs} activeTab={active} onTab={id => onTab(id as AccountTab)}
               tabsFooter={<button type="button" data-testid="account-signout" onClick={() => void signOutAndClose(session, onClose)}
                                   className="w-full min-h-[44px] px-3 flex items-center gap-3 rounded-btn text-left text-callout text-ink bg-transparent active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
                   <span className="shrink-0 flex items-center text-ink-2"><SignOutIcon/></span>{t('day.signOut')}</button>}>
            <div role="tabpanel" aria-label={tabs.find(x => x.id === active)?.label} data-testid={`account-tab-${active}`} className={wide ? '' : 'max-w-[600px]'}>
                {active === 'days' ? <DaysTab session={session} map={map} resorts={resorts} onNeedSignIn={onNeedSignIn} onShowDay={onShowDay} onAreas={onAreas} onDrawn={onDayDrawn}/>
                    : active === 'reports' ? <ReportsTab token={token} track={reportsTrack}/>
                        : token && (active === 'profile' ? <ProfilePage token={token} status={status}/>
                            : <SectionPage id={active} a={account} status={status} token={token} paused={paused} areasUrl={areasUrl} statusUrl={statusUrl}/>)}
            </div>
        </Modal>
    );
}

/** The person's ski days: the same body as the ski day window. */
function DaysTab({session, map, resorts, onNeedSignIn, onShowDay, onAreas, onDrawn}: {
    session: WindowSession; map: maplibregl.Map | null; resorts: Record<string, [number, number]>; onNeedSignIn: () => void; onShowDay: (day: MyUpload) => void;
    onAreas?: (days: MyUpload[]) => void; onDrawn?: (drawn: boolean) => void;
}) {
    return (
        <div data-testid="account-days-tab">
            <DaysPanel active token={session.token} map={map} resorts={resorts} onNeedSignIn={onNeedSignIn} onShowDay={onShowDay} onAreas={onAreas} onDrawn={onDrawn}/>
        </div>
    );
}

function ReportsTab({token, track}: {token: string | null; track: ReportsTrack}) {
    return <div className="max-w-[720px]"><ReportsPanel open token={token} track={track}/></div>;
}

interface DockProps {
    open: boolean;
    width: number;
    token: string | null;
    track: ReportsTrack;
    /** The expand button, Esc and Back: back to the full window. */
    onUndock: () => void;
    /** The close button: the window closes and the track stays drawn. */
    onClose: () => void;
}

/** The Reports tab docked beside the map (from 640 px), with no scrim, so a track shown from it can be seen. Back and
 * Esc first return to the full window; the next one closes it. */
export function ReportsDock({open, width, token, track, onUndock, onClose}: DockProps) {
    const {t} = useLang();
    return (
        <SidePanel open={open} side="right" title={t('account.reports')} width={width} onClose={onClose} onBack={onUndock}
                   actions={<IconButton label={t('reports.undock')} testId="reports-undock" onClick={onUndock}><ExpandIcon/></IconButton>}>
            <ReportsPanel open={open} token={token} track={track}/>
        </SidePanel>
    );
}

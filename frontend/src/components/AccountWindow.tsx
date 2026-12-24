import type maplibregl from 'maplibre-gl'
import type {MyUpload} from '../day/client'
import {useLang, type StringKey} from '../i18n'
import {Button} from '../ui/Button'
import Modal, {type ModalTab} from '../ui/Modal'
import type {AccountState} from './AccountSheet'
import {ProfileTab as ProfileCards, signOutAndClose, useAccountState} from './AccountSheet'
import {DaysPanel} from './DaySheet'
import {ReportsPanel, type ReportsTrack} from './ReportsSheet'
import SidePanel from '../ui/SidePanel'
import {IconButton} from '../ui/Button'
import {ExpandIcon} from '../ui/icons'
import {SignInBody} from './SignInSheet'

export {ProfileTab, signOutAndClose} from './AccountSheet'

export type AccountTab = 'profile' | 'days' | 'reports' | 'studio'

/** What the window needs to know about the person. */
export interface WindowSession {
    token: string | null;
    signedIn: boolean;
    owner: boolean;
    reportCount: number;
    signOut: () => Promise<void>;
}

/** The tabs this person gets: Reports to check for the owner, Studio for editors and the owner. Sign out is not a tab. */
export function accountTabs(s: Pick<WindowSession, 'owner' | 'reportCount'> & {editor: boolean}, t: (k: StringKey) => string): ModalTab[] {
    const tabs: ModalTab[] = [{id: 'profile', label: t('account.tab.profile')}, {id: 'days', label: t('day.mine')}];
    if (s.owner) tabs.push({id: 'reports', label: t('account.tab.reports'), count: s.reportCount});
    if (s.owner || s.editor) tabs.push({id: 'studio', label: t('account.tab.studio'), href: '/studio/'});
    return tabs;
}

/** The window's tabs: the studio shows once the account's own answer says this is an editor. */
export function windowTabs(s: Pick<WindowSession, 'owner' | 'reportCount'>, a: Pick<AccountState, 'editor'>, t: (k: StringKey) => string): ModalTab[] {
    return accountTabs({owner: s.owner, editor: a.editor, reportCount: s.reportCount}, t);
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
    onAddDay: () => void;
    /** The days tab asks for a sign-in when a batch needs one (the account window itself shows it). */
    onNeedSignIn: () => void;
    /** A day tile was chosen: the window closes and the day is drawn on the map. */
    onShowDay: (id: string, label: string) => void;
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
export default function AccountWindow({open, onClose, session, tab, onTab, onSignedIn, onAddDay, onNeedSignIn, onShowDay, onAreas, onDayDrawn, resorts, paused, areasUrl, statusUrl, map = null, reportsTrack}: Props) {
    const {t} = useLang();
    const account = useAccountState({open: open && session.signedIn, token: session.token, onClose});
    if (!session.signedIn) {
        return (
            <Modal open={open} onClose={onClose} title={t('account.signIn')} testId="account-window">
                <div className="max-w-[420px] mx-auto"><SignInBody onSignedIn={onSignedIn}/></div>
            </Modal>
        );
    }
    const tabs = windowTabs(session, account, t);
    const active = resolveTab(tab, tabs);
    const label = tabs.find(x => x.id === active)?.label ?? '';
    return (
        <Modal open={open} onClose={onClose} title={t('account.title')} testId="account-window" tabs={tabs} activeTab={active} onTab={id => onTab(id as AccountTab)}
               tabsFooter={<Button variant="plain" small data-testid="account-signout" className="w-full text-left" onClick={() => void signOutAndClose(session, onClose)}>{t('day.signOut')}</Button>}>
            <div role="tabpanel" aria-label={label} data-testid={`account-tab-${active}`} className="flex flex-col gap-4">
                {active === 'profile' && <ProfileCards a={account} token={session.token} onAddDay={onAddDay} onSeeAll={() => onTab('days')}
                                                       owner={session.owner && session.token ? {token: session.token, paused, areasUrl, statusUrl} : undefined}/>}
                {active === 'days' && <DaysTab session={session} map={map} resorts={resorts} onNeedSignIn={onNeedSignIn} onShowDay={onShowDay} onAreas={onAreas} onDrawn={onDayDrawn}/>}
                {active === 'reports' && session.owner && <ReportsTab token={session.token} track={reportsTrack}/>}
            </div>
        </Modal>
    );
}

/** The person's ski days: the same body as the ski day window. */
function DaysTab({session, map, resorts, onNeedSignIn, onShowDay, onAreas, onDrawn}: {
    session: WindowSession; map: maplibregl.Map | null; resorts: Record<string, [number, number]>; onNeedSignIn: () => void; onShowDay: (id: string, label: string) => void;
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
        <SidePanel open={open} side="right" title={t('account.tab.reports')} width={width} onClose={onClose} onBack={onUndock}
                   actions={<IconButton label={t('reports.undock')} testId="reports-undock" onClick={onUndock}><ExpandIcon/></IconButton>}>
            <ReportsPanel open={open} token={token} track={track}/>
        </SidePanel>
    );
}

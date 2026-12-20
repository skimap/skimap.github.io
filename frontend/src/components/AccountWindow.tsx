import type maplibregl from 'maplibre-gl'
import {useLang, type StringKey} from '../i18n'
import {Button} from '../ui/Button'
import {ListGroup, ListRow} from '../ui/List'
import {UploadIcon} from '../ui/icons'
import Modal, {type ModalTab} from '../ui/Modal'
import type {AccountState} from './AccountSheet'
import {ProfileTab as ProfileCards, signOutAndClose, useAccountState} from './AccountSheet'
import {ReportsPanel} from './ReportsSheet'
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
    /** Opens the ski day window (the list of days lives there until the tiles replace this tab). */
    onOpenDays: () => void;
    areasUrl?: string;
    statusUrl?: string;
    map?: maplibregl.Map | null;
}

/** The account as a window from 640 px. Signed out it holds the sign-in; signed in, the tabs. */
export default function AccountWindow({open, onClose, session, tab, onTab, onSignedIn, onAddDay, onOpenDays, areasUrl, statusUrl, map = null}: Props) {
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
                {active === 'profile' && <ProfileCards a={account} onAddDay={onAddDay} onSeeAll={() => onTab('days')}
                                                       owner={session.owner && session.token ? {token: session.token, areasUrl, statusUrl} : undefined}/>}
                {active === 'days' && <DaysTab onAddDay={onAddDay} onSeeAll={onOpenDays}/>}
                {active === 'reports' && session.owner && <ReportsTab token={session.token} map={map}/>}
            </div>
        </Modal>
    );
}

/** For now a way into the ski day window; the day tiles come with it. */
function DaysTab({onAddDay, onSeeAll}: {onAddDay: () => void; onSeeAll: () => void}) {
    const {t} = useLang();
    return (
        <div data-testid="account-days-tab" className="max-w-[640px]">
            <ListGroup label={t('day.mine')}>
                <ListRow testId="account-days-add" icon={<UploadIcon/>} title={t('day.title')} chevron onClick={onAddDay}/>
                <ListRow testId="account-days-open" title={t('account.seeAll')} chevron onClick={onSeeAll}/>
            </ListGroup>
        </div>
    );
}

function ReportsTab({token, map}: {token: string | null; map: maplibregl.Map | null}) {
    return <div className="max-w-[720px]"><ReportsPanel open token={token} map={map}/></div>;
}

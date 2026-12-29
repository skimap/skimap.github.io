import {useEffect, useRef, useState} from 'react'
import type {StringKey} from '../i18n'
import {useLang} from '../i18n'
import {deleteAccount, logoutOthers, me, myPasskeys, removePasskey, type DayResult, type PasskeyInfo} from '../day/client'
import {googleClientId, linkGoogle, loadGoogle, linkPasskey, setToken, type LinkResult} from '../day/auth'
import {notePersonName, usePersonName} from '../day/person'
import {afterAccountDelete, createGuard, type ActionError} from '../day/dayState'
import {shortcutUrl} from '../day/shortcut'
import {isIos} from '../offline/install'
import {Button} from '../ui/Button'
import {ChevronIcon, PersonIcon} from '../ui/icons'
import {ListGroup, NavRow} from '../ui/List'
import {SectionPage, type OwnerLists} from './AccountPages'
import {accountSections, type AccountSection, type SectionId} from './accountSections'
import {useAccountStatus} from './accountStatus'
import BottomSheet from './BottomSheet'
import MyName from './MyName'
import {stillPaused} from './OwnerTools'
import {TellSwitch} from './TellDays'
import {useBackClose} from './useBackClose'

/** What More shows beside Account. */
export function accountRowValue(s: {signedIn: boolean; owner: boolean}, t: (k: StringKey) => string): string {
    return t(!s.signedIn ? 'account.signIn' : s.owner ? 'account.owner' : 'account.signedIn')
}

/** What the Account sheet knows about how this account signs in; null while it loads or when it could not be read. */
export interface Methods {passkeys: number; google: boolean}

/** What the sheet says after a link attempt: nothing for a dismissed prompt, otherwise the error. */
export function linkError(code: string): ActionError | 'none' {
    if (code === 'cancelled') return 'none';
    if (code === 'staff_account') return 'staff';
    if (code === 'google_already_linked') return 'google_taken';
    if (code === 'unsupported') return 'unsupported';
    if (code === 'sign_in') return 'sign_in';
    if (code === 'fresh_sign_in') return 'fresh';
    if (code === 'last_sign_in') return 'last_sign_in';
    return 'link';
}

/** The new session goes in before anything reads a token (the old one may be gone after a merge); then the sheet reloads. */
export function finishLink(r: LinkResult, deps: {setToken: (t: string) => void; reload: () => void}): {error: ActionError | 'none'; merged: boolean} {
    if (!r.ok) return {error: linkError(r.code), merged: false};
    deps.setToken(r.token);
    deps.reload();
    return {error: 'none', merged: r.merged};
}

/** What the sheet says after removing a passkey or signing the other devices out. */
export function safetyError(r: DayResult<void>, otherwise: 'passkey' | 'others'): ActionError {
    if (r.ok) return null;
    if (r.status === 401) return 'sign_in';
    const known = r.status !== 'offline' && r.code ? linkError(r.code) : 'link';
    return known === 'fresh' || known === 'last_sign_in' ? known : otherwise;
}

/** What Account knows about the person and how they sign in: the id, the sign-in methods, linking, and deleting. */
/** `signInPage`: the page with the sign-in methods is showing, where Google's button is drawn. */
export function useAccountState({open, token, signInPage, onClose}: {open: boolean; token: string | null; signInPage: boolean; onClose: () => void}) {
    const {lang} = useLang();
    const [id, setId] = useState<string | null>(null);
    const [methods, setMethods] = useState<Methods | null>(null);
    // Whether the studio opens for this account, from the same /day/me answer; false until it comes.
    const [editor, setEditor] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<ActionError>(null);
    const [merged, setMerged] = useState(false);
    const [keys, setKeys] = useState<PasskeyInfo[] | null>(null);
    /** What the last action did, when nothing else on the screen shows it. */
    const [note, setNote] = useState<StringKey | null>(null);
    const [linking, setLinking] = useState(false);
    const [reloads, setReloads] = useState(0);
    const guard = useRef(createGuard());
    const slot = useRef<HTMLDivElement>(null);
    const tokenRef = useRef(token);
    tokenRef.current = token;
    const clientId = googleClientId();
    // Nothing said or asked on an earlier visit to the page.
    useEffect(() => { if (open && signInPage) { setConfirming(false); setError(null); setMerged(false); setNote(null); } }, [open, signInPage]);
    useEffect(() => {
        if (!open || !token) return;
        let live = true;
        void me(token).then(r => {
            if (!live) return;
            if (r.ok) {
                setId(r.data.id);
                setEditor(r.data.editor === true);
                notePersonName(token, r.data.name);
                setMethods(typeof r.data.passkeys === 'number' ? {passkeys: r.data.passkeys, google: r.data.google === true} : null);
            } else if (r.status === 401) { setToken(null); onClose(); }
            else setId(cur => cur ?? '');
        });
        void myPasskeys(token).then(r => { if (live && r.ok && Array.isArray(r.data?.passkeys)) setKeys(r.data.passkeys); });
        return () => { live = false; };
    }, [open, token, reloads]); // eslint-disable-line react-hooks/exhaustive-deps
    // Not the previous account's id while a different session loads.
    useEffect(() => { setId(null); setMethods(null); setKeys(null); setEditor(false); }, [open, token]);

    const link = (start: (tk: string) => Promise<LinkResult>, done: StringKey) => {
        const tk = tokenRef.current;
        if (!tk) return;
        void guard.current.run(async () => {
            setLinking(true); setError(null); setMerged(false); setNote(null);
            try {
                const r = await start(tk);
                const o = finishLink(r, {setToken, reload: () => setReloads(n => n + 1)});
                if (o.error === 'sign_in') { setToken(null); onClose(); return; }
                setError(o.error === 'none' ? null : o.error);
                setMerged(o.merged);
                setNote(o.error === 'none' && !o.merged && r.ok ? done : null);
            } finally {
                setLinking(false);
            }
        });
    };
    const showGoogle = !!methods && !methods.google && !!clientId;
    useEffect(() => {
        const el = slot.current;
        if (!open || !signInPage || !showGoogle || !el) return;
        let live = true;
        void loadGoogle(clientId, credential => { if (live) link(tk => linkGoogle(tk, credential), 'account.linked'); }, el,
            {lang, dark: window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false});
        return () => { live = false; };
    }, [open, signInPage, showGoogle, clientId, lang]); // eslint-disable-line react-hooks/exhaustive-deps
    /** Removing a passkey and signing out elsewhere: one at a time, then the list is read again. */
    const secure = (act: (tk: string) => Promise<DayResult<void>>, otherwise: 'passkey' | 'others', done: StringKey | null) => {
        const tk = tokenRef.current;
        if (!tk) return;
        void guard.current.run(async () => {
            setLinking(true); setError(null); setMerged(false); setNote(null);
            try {
                const failed = safetyError(await act(tk), otherwise);
                if (failed === 'sign_in') { setToken(null); onClose(); return; }
                setError(failed);
                if (!failed) { setNote(done); setReloads(n => n + 1); }
            } finally {
                setLinking(false);
            }
        });
    };
    const erase = () => {
        if (!token) return;
        void guard.current.run(async () => {
            setError(null);
            const o = afterAccountDelete(await deleteAccount(token));
            setError(o.actionError);
            if (o.clearToken) { setToken(null); onClose(); }
        });
    };
    return {
        id, methods, keys, note, editor, reloads, confirming, setConfirming, error, merged, linking, slot, showGoogle, erase,
        addPasskey: () => link(tk => linkPasskey(tk, 'register'), 'account.linked'),
        usePasskey: () => link(tk => linkPasskey(tk, 'login'), 'account.sameKey'),
        dropPasskey: (key: string) => secure(tk => removePasskey(key, tk), 'passkey', null),
        signOutOthers: () => secure(logoutOthers, 'others', 'account.signedOutOthers'),
    };
}
export type AccountState = ReturnType<typeof useAccountState>;

/** Signing out ends the session and closes whatever shows it. */
export async function signOutAndClose(session: {signOut: () => Promise<void>}, onClose: () => void): Promise<void> {
    onClose();
    await session.signOut();
}

interface AccountSheetProps {
    open: boolean;
    onClose: () => void;
    token: string | null;
    owner: boolean;
    /** The live map says automatic builds are paused (shown to owners). */
    paused?: boolean;
    areasUrl?: string;
    statusUrl?: string;
    reportCount: number;
    onReports: () => void;
    onYourDays: () => void;
    onSignOut: () => Promise<void>;
}

/** The name, large, on top of the first page. It keeps its place while the account loads; a server from before names has none. */
function NameRow({token, loading, onClick}: {token: string; loading: boolean; onClick: () => void}) {
    const {t} = useLang();
    const name = usePersonName(token);
    if (name === undefined && !loading) return null;
    return (
        <button type="button" data-testid="account-name-row" disabled={name === undefined} onClick={onClick}
                className="w-full min-h-[64px] flex items-center gap-3 px-1 text-left rounded-tile active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
            <span aria-hidden="true" className="shrink-0 w-14 h-14 rounded-full bg-accent-tint text-accent-text grid place-items-center text-title font-bold">
                {name ? [...name][0].toUpperCase() : <PersonIcon size={28}/>}
            </span>
            <span className="flex-1 min-w-0">
                <span className={`block text-headline font-bold break-words ${name ? 'text-ink' : 'text-accent-text'}`}>{name ?? (name === null ? t('account.nameAdd') : '')}</span>
                {name && <span className="block text-subhead text-ink-2">{t('account.nameChange')}</span>}
            </span>
            {name !== undefined && <span className="shrink-0 pr-3 text-ink-3 flex items-center"><ChevronIcon size={18}/></span>}
        </button>
    );
}

interface ListProps {
    sections: AccountSection[];
    token: string;
    /** The account has not answered yet. */
    loading: boolean;
    onOpen: (page: SectionId | 'name') => void;
    onSignOut: () => void;
}

/** The first page: a row for each section, on one phone screen. */
export function AccountList({sections, token, loading, onOpen, onSignOut}: ListProps) {
    const {t} = useLang();
    const row = ({id, icon, title, value, tone, href}: AccountSection) => <NavRow key={id} testId={`account-row-${id}`} icon={icon} title={title} value={value} tone={tone} href={href} onClick={() => onOpen(id)}/>;
    const own = sections.filter(s => s.group === 'own'), site = sections.filter(s => s.group === 'site');
    return (
        <div className="flex flex-col gap-5 pb-2">
            <NameRow token={token} loading={loading} onClick={() => onOpen('name')}/>
            <ListGroup>
                {own.filter(s => s.id === 'days').map(row)}
                <TellSwitch token={token}/>
            </ListGroup>
            <ListGroup>{own.filter(s => s.id !== 'days').map(row)}</ListGroup>
            {site.length > 0 && <ListGroup label={t('account.ownerSection')}>{site.map(row)}</ListGroup>}
            <Button variant="plain" full data-testid="account-signout" onClick={onSignOut}>{t('day.signOut')}</Button>
        </div>
    );
}

interface AccountSheetProps extends OwnerLists {
    open: boolean;
    onClose: () => void;
    token: string | null;
    owner: boolean;
    reportCount: number;
    onReports: () => void;
    onYourDays: () => void;
    onSignOut: () => Promise<void>;
}

/** The account on a phone: a full-screen sheet with a list, and a page for each row. Signed out, the sign-in sheet opens instead. */
export default function AccountSheet({open, onClose, token, owner, paused = false, areasUrl, statusUrl, reportCount, onReports, onYourDays, onSignOut}: AccountSheetProps) {
    const {t} = useLang();
    const [wanted, setPage] = useState<SectionId | 'name' | null>(null);
    useEffect(() => { if (!open) setPage(null); }, [open]);
    const a = useAccountState({open, token, signInPage: wanted === 'signIn', onClose});
    const status = useAccountStatus({open, token, owner, reloads: a.reloads, onSite: wanted === 'site'});
    const sections = accountSections({status, owner, editor: a.editor, reportCount, paused: stillPaused(paused), ios: isIos(navigator), shortcut: shortcutUrl(), now: new Date()}, t);
    // A page whose row went away (the key was switched off where nothing else offers the shortcut) leads back to the list.
    const title = wanted === 'name' ? t('live.name') : sections.find(s => s.id === wanted)?.title;
    const page = title === undefined ? null : wanted;
    const back = () => setPage(null);
    useBackClose(open, () => {
        if (page === null) return onClose();
        back();
        return 'stay';
    });
    return (
        <BottomSheet open={open} onClose={onClose} size="full" title={title ?? t('account.title')} page={page ?? 'list'} onBack={page === null ? undefined : back}>
            <div data-testid="account-sheet" className="pt-1">
                {token && (page === null
                    ? <AccountList sections={sections} token={token} loading={a.id === null} onSignOut={() => void signOutAndClose({signOut: onSignOut}, onClose)}
                                   onOpen={id => { if (id === 'days') onYourDays(); else if (id === 'reports') onReports(); else setPage(id); }}/>
                    : page === 'name' ? <MyName token={token} untitled/>
                        : <SectionPage id={page} a={a} status={status} token={token} paused={paused} areasUrl={areasUrl} statusUrl={statusUrl}/>)}
            </div>
        </BottomSheet>
    );
}

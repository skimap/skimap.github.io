import {useEffect, useRef, useState, type RefObject} from 'react'
import type {StringKey} from '../i18n'
import {format, useLang} from '../i18n'
import {deleteAccount, me} from '../day/client'
import {googleClientId, linkGoogle, loadGoogle, linkPasskey, setToken, type LinkResult} from '../day/auth'
import {afterAccountDelete, createGuard, type ActionError} from '../day/dayState'
import {Button} from '../ui/Button'
import {FlagIcon, PasskeyIcon, UploadIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import OwnerTools from './OwnerTools';
import PriorityList from './PriorityList';
import BottomSheet from './BottomSheet'
import {ActionNote} from './DaySheet'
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
    return 'link';
}

/** The new session goes in before anything reads a token (the old one may be gone after a merge); then the sheet reloads. */
export function finishLink(r: LinkResult, deps: {setToken: (t: string) => void; reload: () => void}): {error: ActionError | 'none'; merged: boolean} {
    if (!r.ok) return {error: linkError(r.code), merged: false};
    deps.setToken(r.token);
    deps.reload();
    return {error: 'none', merged: r.merged};
}

interface MethodsProps {
    methods: Methods;
    busy: boolean;
    /** Where Google's button is drawn, when Google is not linked yet and is configured. */
    googleSlot: RefObject<HTMLDivElement> | null;
    onAddPasskey: () => void;
    onUsePasskey: () => void;
}

function SignInMethods({methods, busy, googleSlot, onAddPasskey, onUsePasskey}: MethodsProps) {
    const {t} = useLang();
    return (
        <>
            <ListGroup label={t('account.methods')}>
                <ListRow testId="account-passkeys" icon={<PasskeyIcon/>} title={format(t('account.passkeys'), {n: methods.passkeys})}/>
                <ListRow testId="account-add-passkey" title={t('account.addPasskey')} chevron onClick={busy ? undefined : onAddPasskey}/>
                <ListRow testId="account-use-passkey" title={t('account.usePasskey')} chevron onClick={busy ? undefined : onUsePasskey}/>
                {methods.google && <ListRow testId="account-google-linked" title={t('account.googleLinked')}/>}
                {/* Light colour scheme on the frame's element, as in the sign-in sheet: a dark page would give Google's frame a white backdrop. */}
                {!methods.google && googleSlot && <div data-testid="account-google-slot" ref={googleSlot} className="flex min-h-[44px] items-center justify-center px-4 py-2 [color-scheme:light]"/>}
            </ListGroup>
            <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.methodsHint')}</p>
        </>
    );
}

/** The account's id with a Copy button. */
export function AccountIdCard({id}: {id: string | null}) {
    const {t} = useLang();
    const [copied, setCopied] = useState(false);
    const copy = () => {
        if (!id) return;
        void navigator.clipboard?.writeText(id).then(() => setCopied(true), () => {});
    };
    return (
        <>
            <ListGroup label={t('account.id')}>
                <div className="flex items-center gap-3 px-4 py-2 min-h-[44px]">
                    <span data-testid="account-id" className="flex-1 min-w-0 break-all font-mono text-callout text-ink select-all">
                        {id === null ? t('account.loading') : id === '' ? t('account.idFailed') : id}
                    </span>
                    {id && <Button variant="plain" small data-testid="account-copy" onClick={copy}>{t(copied ? 'account.copied' : 'account.copy')}</Button>}
                </div>
            </ListGroup>
            <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.idHint')}</p>
        </>
    );
}

/** Deleting the account asks first and says what goes with it. */
export function DangerZone({confirming, onAsk, onConfirm, onCancel}: {confirming: boolean; onAsk: () => void; onConfirm: () => void; onCancel: () => void}) {
    const {t} = useLang();
    return (
        <section data-testid="account-danger" className="flex flex-col gap-2">
            <h3 className="m-0 px-4 text-footnote font-semibold uppercase text-ink-2">{t('account.danger')}</h3>
            {!confirming && <Button variant="destructive" full onClick={onAsk}>{t('day.deleteAccount')}</Button>}
            {confirming && (
                <div role="alert" className="flex flex-col gap-2">
                    <p className="m-0 text-subhead text-ink-2">{t('day.deleteAccountConfirm')}</p>
                    <Button variant="destructive-confirm" full onClick={onConfirm}>{t('day.deleteAccountYes')}</Button>
                    <Button variant="plain" full onClick={onCancel}>{t('day.keep')}</Button>
                </div>
            )}
        </section>
    );
}

/** Everything the account pieces share: the id, the sign-in methods, linking, and deleting. */
export function useAccountState({open, token, onClose}: {open: boolean; token: string | null; onClose: () => void}) {
    const {lang} = useLang();
    const [id, setId] = useState<string | null>(null);
    const [methods, setMethods] = useState<Methods | null>(null);
    // Whether the studio opens for this account, from the same /day/me answer; false until it comes.
    const [editor, setEditor] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<ActionError>(null);
    const [merged, setMerged] = useState(false);
    const [linking, setLinking] = useState(false);
    const [reloads, setReloads] = useState(0);
    const guard = useRef(createGuard());
    const slot = useRef<HTMLDivElement>(null);
    const tokenRef = useRef(token);
    tokenRef.current = token;
    const clientId = googleClientId();
    useEffect(() => { if (open) { setConfirming(false); setError(null); setMerged(false); } }, [open]);
    useEffect(() => {
        if (!open || !token) return;
        let live = true;
        void me(token).then(r => {
            if (!live) return;
            if (r.ok) {
                setId(r.data.id);
                setEditor(r.data.editor === true);
                setMethods(typeof r.data.passkeys === 'number' ? {passkeys: r.data.passkeys, google: r.data.google === true} : null);
            } else if (r.status === 401) { setToken(null); onClose(); }
            else setId(cur => cur ?? '');
        });
        return () => { live = false; };
    }, [open, token, reloads]); // eslint-disable-line react-hooks/exhaustive-deps
    // Not the previous account's id while a different session loads.
    useEffect(() => { setId(null); setMethods(null); setEditor(false); }, [open, token]);

    const link = (start: (tk: string) => Promise<LinkResult>) => {
        const tk = tokenRef.current;
        if (!tk) return;
        void guard.current.run(async () => {
            setLinking(true); setError(null); setMerged(false);
            try {
                const o = finishLink(await start(tk), {setToken, reload: () => setReloads(n => n + 1)});
                if (o.error === 'sign_in') { setToken(null); onClose(); return; }
                setError(o.error === 'none' ? null : o.error);
                setMerged(o.merged);
            } finally {
                setLinking(false);
            }
        });
    };
    const showGoogle = !!methods && !methods.google && !!clientId;
    useEffect(() => {
        const el = slot.current;
        if (!open || !showGoogle || !el) return;
        let live = true;
        void loadGoogle(clientId, credential => { if (live) link(tk => linkGoogle(tk, credential)); }, el,
            {lang, dark: window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false});
        return () => { live = false; };
    }, [open, showGoogle, clientId, lang]); // eslint-disable-line react-hooks/exhaustive-deps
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
        id, methods, editor, confirming, setConfirming, error, merged, linking, slot, showGoogle, erase,
        addPasskey: () => link(tk => linkPasskey(tk, 'register')),
        usePasskey: () => link(tk => linkPasskey(tk, 'login')),
    };
}
export type AccountState = ReturnType<typeof useAccountState>;

/** Signing out ends the session and closes whatever shows it. */
export async function signOutAndClose(session: {signOut: () => Promise<void>}, onClose: () => void): Promise<void> {
    onClose();
    await session.signOut();
}

/** The merged note, shown after two accounts were joined. */
export function MergedNote({merged}: {merged: boolean}) {
    const {t} = useLang();
    return merged ? <p role="status" data-testid="account-merged" className="m-0 text-subhead font-semibold text-ink">{t('account.merged')}</p> : null;
}

interface BodyProps {
    /** The account id, null while it loads, '' when it could not be loaded. */
    id: string | null;
    owner: boolean;
    token?: string | null;
    /** The live map says automatic builds are paused (shown to owners). */
    paused?: boolean;
    /** areas.json and europe-status.json for the owner's "Get these first" list. */
    areasUrl?: string;
    statusUrl?: string;
    reportCount: number;
    onReports: () => void;
    onYourDays: () => void;
    confirming: boolean;
    onSignOut: () => void;
    onAsk: () => void;
    onConfirm: () => void;
    onCancel: () => void;
    /** Present once the account's sign-in methods are known. */
    methods?: Methods | null;
    linking?: boolean;
    googleSlot?: RefObject<HTMLDivElement> | null;
    onAddPasskey?: () => void;
    onUsePasskey?: () => void;
}

/** The phone's account sheet: sign-in methods, your days, the owner's tools, your id, then leaving. */
export function AccountBody({id, owner, token, paused, areasUrl, statusUrl, reportCount, onReports, onYourDays, confirming, onSignOut, onAsk, onConfirm, onCancel, methods, linking = false, googleSlot = null, onAddPasskey = () => {}, onUsePasskey = () => {}}: BodyProps) {
    const {t} = useLang();
    return (
        <div className="flex flex-col gap-5 pb-2">
            {methods && <SignInMethods methods={methods} busy={linking} googleSlot={googleSlot} onAddPasskey={onAddPasskey} onUsePasskey={onUsePasskey}/>}
            <ListGroup label={t('day.mine')}>
                <ListRow testId="account-days" icon={<UploadIcon/>} title={t('day.mine')} chevron onClick={onYourDays}/>
                {token && <TellSwitch token={token}/>}
            </ListGroup>
            {owner && <>
                <ListGroup label={t('account.ownerSection')}>
                    <ListRow testId="account-reports" icon={<FlagIcon/>} title={t('account.reports')} value={String(reportCount)} chevron onClick={onReports}/>
                    {token && <OwnerTools token={token} paused={paused}/>}
                </ListGroup>
                <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.reportsHint')}</p>
                {token && <PriorityList token={token} areasUrl={areasUrl} statusUrl={statusUrl}/>}
            </>}
            <AccountIdCard id={id}/>
            <Button variant="plain" full onClick={onSignOut}>{t('day.signOut')}</Button>
            <DangerZone confirming={confirming} onAsk={onAsk} onConfirm={onConfirm} onCancel={onCancel}/>
        </div>
    );
}

/** The profile tab of the account window: sign-in methods, your days, your id and the danger zone. */
export function ProfileTab({a, onAddDay, onSeeAll, owner, token}: {a: AccountState; onAddDay: () => void; onSeeAll: () => void; token?: string | null; owner?: {token: string; paused?: boolean; areasUrl?: string; statusUrl?: string}}) {
    const {t} = useLang();
    return (
        <div data-testid="account-profile" className="flex flex-col gap-5 pb-2 max-w-[640px]">
            <ActionNote error={a.error}/>
            <MergedNote merged={a.merged}/>
            {a.methods && <SignInMethods methods={a.methods} busy={a.linking} googleSlot={a.showGoogle ? a.slot : null} onAddPasskey={a.addPasskey} onUsePasskey={a.usePasskey}/>}
            <ListGroup label={t('day.mine')}>
                <ListRow testId="account-add-day" icon={<UploadIcon/>} title={t('day.title')} chevron onClick={onAddDay}/>
                <ListRow testId="account-see-all" title={t('account.seeAll')} chevron onClick={onSeeAll}/>
                {token && <TellSwitch token={token}/>}
            </ListGroup>
            <AccountIdCard id={a.id}/>
            {owner && <>
                <ListGroup label={t('account.ownerSection')}><OwnerTools token={owner.token} paused={owner.paused}/></ListGroup>
                <PriorityList token={owner.token} areasUrl={owner.areasUrl} statusUrl={owner.statusUrl}/>
            </>}
            <DangerZone confirming={a.confirming} onAsk={() => a.setConfirming(true)} onConfirm={a.erase} onCancel={() => a.setConfirming(false)}/>
        </div>
    );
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

/** The account on a phone: a full-screen sheet. Signed out, the sign-in sheet opens instead. */
export default function AccountSheet({open, onClose, token, owner, paused, areasUrl, statusUrl, reportCount, onReports, onYourDays, onSignOut}: AccountSheetProps) {
    const {t} = useLang();
    useBackClose(open, onClose);
    const a = useAccountState({open, token, onClose});
    return (
        <BottomSheet open={open} onClose={onClose} size="full" title={t('account.title')}>
            <div data-testid="account-sheet" className="flex flex-col gap-3">
                <ActionNote error={a.error}/>
                <MergedNote merged={a.merged}/>
                <AccountBody id={a.id} owner={owner} token={token} paused={paused} areasUrl={areasUrl} statusUrl={statusUrl} reportCount={reportCount} onReports={onReports} onYourDays={onYourDays}
                             confirming={a.confirming} onSignOut={() => void signOutAndClose({signOut: onSignOut}, onClose)} onAsk={() => a.setConfirming(true)}
                             onConfirm={a.erase} onCancel={() => a.setConfirming(false)}
                             methods={a.methods} linking={a.linking} googleSlot={a.showGoogle ? a.slot : null}
                             onAddPasskey={a.addPasskey} onUsePasskey={a.usePasskey}/>
            </div>
        </BottomSheet>
    );
}

import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import type {PasskeyInfo} from '../day/client'
import {formatDate} from '../map/descents'
import {Button} from '../ui/Button'
import {ListGroup, ListRow} from '../ui/List'
import {PrivacyLink} from '../ui/PrivacyLink'
import type {AccountState, Methods} from './AccountSheet'
import type {SectionId} from './accountSections'
import type {AccountStatus, Loaded} from './accountStatus'
import {ActionNote} from './DaySheet'
import {LimitsView} from './Limits'
import MyName from './MyName'
import MySpeedGroup from './MySpeed'
import OwnerTools from './OwnerTools'
import PriorityList from './PriorityList'
import ShortcutKey from './ShortcutKey'
import SnowModel from './SnowModel'
import {TellSwitch} from './TellDays'

// What a row of Account opens: a page of the sheet on a phone, a tab of the window on a laptop.

/** The part, or a line saying that it loads or did not. */
function Page<T>({of, retry, children}: {of: Loaded<T>; retry: () => void; children: (data: T) => ReactNode}) {
    const {t} = useLang();
    if (of.state === 'ready') return <>{children(of.data)}</>;
    if (of.state === 'loading') return <p className="m-0 px-4 text-subhead text-ink-2">{t('account.loading')}</p>;
    return (
        <div className="flex flex-col items-start gap-3">
            <p role="alert" className="m-0 px-4 text-subhead text-ink">{t('account.pageFailed')}</p>
            <Button variant="secondary" small onClick={retry}>{t('day.batch.retry')}</Button>
        </div>
    );
}

/** One passkey, with a Remove button that asks first. */
function PasskeyRow({info, busy, onRemove}: {info: PasskeyInfo; busy: boolean; onRemove?: (id: string) => void}) {
    const {t, lang} = useLang();
    const [asking, setAsking] = useState(false);
    const day = info.added ? formatDate(info.added.slice(0, 10), lang) : null;
    return (
        <div data-testid="account-passkey" className="flex flex-col gap-2 px-4 py-2">
            <div className="flex items-center gap-3 min-h-[44px]">
                <span className="flex-1 min-w-0 text-body text-ink">
                    {t('account.passkeyOld')}
                    {day && <span className="block text-footnote text-ink-2">{format(t('account.passkeyAdded'), {date: day})}</span>}
                </span>
                {onRemove && !asking && <Button variant="plain" small className="-mr-4" disabled={busy} onClick={() => setAsking(true)}>{t('account.passkeyRemove')}</Button>}
            </div>
            {asking && (
                <div role="alert" className="flex flex-col gap-2">
                    <p className="m-0 text-subhead text-ink-2">{t('account.passkeyRemoveAsk')}</p>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="destructive-confirm" small disabled={busy} onClick={() => { setAsking(false); onRemove?.(info.id); }}>{t('account.passkeyRemoveYes')}</Button>
                        <Button variant="plain" small onClick={() => setAsking(false)}>{t('day.keep')}</Button>
                    </div>
                </div>
            )}
        </div>
    );
}

interface MethodsProps {
    methods: Methods;
    /** Each passkey with the day it was added; null while unknown or with an older server. */
    keys?: PasskeyInfo[] | null;
    onRemovePasskey?: (id: string) => void;
    onSignOutOthers?: () => void;
    busy: boolean;
    /** Where Google's button is drawn, when Google is not linked yet and is configured. */
    googleSlot: RefObject<HTMLDivElement> | null;
    onAddPasskey: () => void;
    onUsePasskey: () => void;
}

const HINT = 'm-0 -mt-3 px-4 text-footnote text-ink-2';

export function SignInMethods({methods, keys = null, busy, googleSlot, onAddPasskey, onUsePasskey, onRemovePasskey, onSignOutOthers}: MethodsProps) {
    const {t} = useLang();
    // The last way in stays: the server refuses to remove it, so the button is not offered.
    const canRemove = !!keys && (keys.length > 1 || methods.google);
    const act = (testId: string, title: StringKey, run: () => void) => (
        <button type="button" disabled={busy} data-testid={testId} onClick={run}
                className="w-full min-h-[50px] px-4 py-2 text-left text-body text-accent-text active:bg-separator disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            {t(title)}
        </button>
    );
    return (
        <>
            <ListGroup label={t('account.methods')}>
                {methods.google && (
                    <div data-testid="account-google-linked" className="min-h-[50px] flex items-center gap-3 px-4 py-2 text-body text-ink">
                        <span className="flex-1">Google</span><span className="text-ink-2">{t('account.googleLinked')}</span>
                    </div>
                )}
                {/* Light colour scheme on the frame's element, as in the sign-in sheet: a dark page would give Google's frame a white backdrop. */}
                {!methods.google && googleSlot && <div data-testid="account-google-slot" ref={googleSlot} className="flex min-h-[44px] items-center justify-center px-4 py-2 [color-scheme:light]"/>}
                {keys && keys.length > 0
                    ? keys.map(k => <PasskeyRow key={k.id} info={k} busy={busy} onRemove={canRemove ? onRemovePasskey : undefined}/>)
                    : <ListRow testId="account-passkeys" title={format(t('account.passkeys'), {n: methods.passkeys})}/>}
                {act('account-add-passkey', 'account.addPasskey', onAddPasskey)}
            </ListGroup>
            <p className={HINT}>{t('account.passkeyHint')}{!methods.google && googleSlot && ` ${t('account.googleHint')}`}</p>
            <ListGroup label={t('account.devices')}>
                {onSignOutOthers && act('account-sign-out-others', 'account.signOutOthers', onSignOutOthers)}
                {act('account-use-passkey', 'account.usePasskey', onUsePasskey)}
            </ListGroup>
            <p className={HINT}>{t('account.usePasskeyHint')}</p>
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
            <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.idHint')} <PrivacyLink/></p>
        </>
    );
}

/** Deleting the account asks first and says what goes with it. */
export function DangerZone({confirming, onAsk, onConfirm, onCancel}: {confirming: boolean; onAsk: () => void; onConfirm: () => void; onCancel: () => void}) {
    const {t} = useLang();
    const question = useRef<HTMLDivElement>(null);
    // The last thing on the page, so the question opens below the edge of the screen: bring it in, and let a screen reader land on it.
    useEffect(() => {
        if (!confirming) return;
        question.current?.scrollIntoView?.({block: 'nearest'});
        question.current?.focus({preventScroll: true});
    }, [confirming]);
    return (
        <section data-testid="account-danger" className="flex flex-col gap-2">
            {!confirming && <Button variant="destructive" full onClick={onAsk}>{t('day.deleteAccount')}</Button>}
            {confirming && (
                <div role="alert" ref={question} tabIndex={-1} className="flex flex-col gap-2 outline-none">
                    <p className="m-0 text-subhead text-ink-2">{t('day.deleteAccountConfirm')}</p>
                    <Button variant="destructive-confirm" full onClick={onConfirm}>{t('day.deleteAccountYes')}</Button>
                    <Button variant="plain" full onClick={onCancel}>{t('day.keep')}</Button>
                </div>
            )}
        </section>
    );
}

/** The merged note, shown after two accounts were joined, or what else the last action did. */
export function MergedNote({merged, note = null}: {merged: boolean; note?: StringKey | null}) {
    const {t} = useLang();
    if (!merged && note) return <p role="status" data-testid="account-note" className="m-0 text-subhead font-semibold text-ink">{t(note)}</p>;
    return merged ? <p role="status" data-testid="account-merged" className="m-0 text-subhead font-semibold text-ink">{t('account.merged')}</p> : null;
}

/** How they sign in, the account's id, and deleting it. */
export function SignInPage({a}: {a: AccountState}) {
    return (
        <div data-testid="account-signin-page" className="flex flex-col gap-5">
            <ActionNote error={a.error}/>
            <MergedNote merged={a.merged} note={a.note}/>
            {a.methods && <SignInMethods methods={a.methods} keys={a.keys} busy={a.linking} googleSlot={a.showGoogle ? a.slot : null} onAddPasskey={a.addPasskey} onUsePasskey={a.usePasskey}
                                         onRemovePasskey={a.dropPasskey} onSignOutOthers={a.signOutOthers}/>}
            <AccountIdCard id={a.id}/>
            <DangerZone confirming={a.confirming} onAsk={() => a.setConfirming(true)} onConfirm={a.erase} onCancel={() => a.setConfirming(false)}/>
        </div>
    );
}

/** The laptop's first tab: what the phone's first page has besides the rows, and the speed. */
export function ProfilePage({token, status}: {token: string; status: AccountStatus}) {
    return (
        <div data-testid="account-profile" className="flex flex-col gap-5">
            <MyName token={token}/>
            <TellSwitch token={token} alone/>
            {status.speed.state !== 'absent' && <Page of={status.speed} retry={status.retry}>{s => <MySpeedGroup token={token} speed={s} onSpeed={status.setSpeed} titled/>}</Page>}
        </div>
    );
}

export interface OwnerLists {
    /** The live map says automatic builds are paused (shown to owners). */
    paused?: boolean;
    /** areas.json and europe-status.json for the owner's "Get these first" list. */
    areasUrl?: string;
    statusUrl?: string;
}

/** The page of a section that has one here; the days, the reports and Studio open elsewhere. */
export function SectionPage({id, a, status, token, paused, areasUrl, statusUrl}: {id: SectionId; a: AccountState; status: AccountStatus; token: string} & OwnerLists) {
    switch (id) {
        case 'speed': return <Page of={status.speed} retry={status.retry}>{s => <MySpeedGroup token={token} speed={s} onSpeed={status.setSpeed}/>}</Page>;
        case 'shortcut': return <Page of={status.key} retry={status.retry}>{k => <ShortcutKey token={token} info={k} onInfo={status.setKey}/>}</Page>;
        case 'limits': return <Page of={status.limits} retry={status.retry}>{l => <LimitsView limits={l}/>}</Page>;
        case 'snow': return <Page of={status.snow} retry={status.retry}>{info => <SnowModel info={info}/>}</Page>;
        case 'signIn': return <SignInPage a={a}/>;
        case 'site': return (
            <div data-testid="account-site" className="flex flex-col gap-5">
                <ListGroup><OwnerTools token={token} paused={paused}/></ListGroup>
                <PriorityList token={token} areasUrl={areasUrl} statusUrl={statusUrl}/>
            </div>
        );
        default: return null;
    }
}

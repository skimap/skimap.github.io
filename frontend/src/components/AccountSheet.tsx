import {useEffect, useRef, useState} from 'react'
import type {StringKey} from '../i18n'
import {useLang} from '../i18n'
import {deleteAccount, me} from '../day/client'
import {setToken} from '../day/auth'
import {afterAccountDelete, createGuard, type ActionError} from '../day/dayState'
import {Button} from '../ui/Button'
import {FlagIcon, UploadIcon} from '../ui/icons'
import {ListGroup, ListRow} from '../ui/List'
import OwnerTools from './OwnerTools';
import PriorityList from './PriorityList';
import BottomSheet from './BottomSheet'
import {AccountActions, ActionNote} from './DaySheet'
import {useBackClose} from './useBackClose'

/** What More shows beside Account. */
export function accountRowValue(s: {signedIn: boolean; owner: boolean}, t: (k: StringKey) => string): string {
    return t(!s.signedIn ? 'account.signIn' : s.owner ? 'account.owner' : 'account.signedIn')
}

interface BodyProps {
    /** The account id, null while it loads, '' when it could not be loaded. */
    id: string | null;
    owner: boolean;
    token?: string | null;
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
}

/** Who you are signed in as, the owner's way to the reports, your days, and leaving. */
export function AccountBody({id, owner, token, areasUrl, statusUrl, reportCount, onReports, onYourDays, confirming, onSignOut, onAsk, onConfirm, onCancel}: BodyProps) {
    const {t} = useLang();
    const [copied, setCopied] = useState(false);
    const copy = () => {
        if (!id) return;
        void navigator.clipboard?.writeText(id).then(() => setCopied(true), () => {});
    };
    return (
        <div className="flex flex-col gap-5 pb-2">
            <ListGroup label={t('account.id')}>
                <div className="flex items-center gap-3 px-4 py-2 min-h-[44px]">
                    <span data-testid="account-id" className="flex-1 min-w-0 break-all font-mono text-callout text-ink select-all">
                        {id === null ? t('account.loading') : id === '' ? t('account.idFailed') : id}
                    </span>
                    {id && <Button variant="plain" small data-testid="account-copy" onClick={copy}>{t(copied ? 'account.copied' : 'account.copy')}</Button>}
                </div>
            </ListGroup>
            <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.idHint')}</p>
            {owner && <>
                <ListGroup label={t('account.ownerSection')}>
                    <ListRow testId="account-reports" icon={<FlagIcon/>} title={t('account.reports')} value={String(reportCount)} chevron onClick={onReports}/>
                    {token && <OwnerTools token={token}/>}
                </ListGroup>
                <p className="m-0 -mt-3 px-4 text-footnote text-ink-2">{t('account.reportsHint')}</p>
                {token && <PriorityList token={token} areasUrl={areasUrl} statusUrl={statusUrl}/>}
            </>}
            <ListGroup>
                <ListRow testId="account-days" icon={<UploadIcon/>} title={t('day.mine')} chevron onClick={onYourDays}/>
            </ListGroup>
            <AccountActions confirming={confirming} onSignOut={onSignOut} onAsk={onAsk} onConfirm={onConfirm} onCancel={onCancel}/>
        </div>
    );
}

interface AccountSheetProps {
    open: boolean;
    onClose: () => void;
    token: string | null;
    owner: boolean;
    areasUrl?: string;
    statusUrl?: string;
    reportCount: number;
    onReports: () => void;
    onYourDays: () => void;
    onSignOut: () => Promise<void>;
}

/** More → Account, for a signed-in person. Signed out, More opens the sign-in sheet instead. */
export default function AccountSheet({open, onClose, token, owner, areasUrl, statusUrl, reportCount, onReports, onYourDays, onSignOut}: AccountSheetProps) {
    const {t} = useLang();
    useBackClose(open, onClose);
    const [id, setId] = useState<string | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<ActionError>(null);
    const guard = useRef(createGuard());
    useEffect(() => {
        if (!open || !token) return;
        let live = true;
        setId(null); setConfirming(false); setError(null);
        void me(token).then(r => {
            if (!live) return;
            if (r.ok) setId(r.data.id);
            else if (r.status === 401) { setToken(null); onClose(); }
            else setId('');
        });
        return () => { live = false; };
    }, [open, token]); // eslint-disable-line react-hooks/exhaustive-deps
    const erase = () => {
        if (!token) return;
        void guard.current.run(async () => {
            setError(null);
            const o = afterAccountDelete(await deleteAccount(token));
            setError(o.actionError);
            if (o.clearToken) { setToken(null); onClose(); }
        });
    };
    return (
        <BottomSheet open={open} onClose={onClose} title={t('account.title')}>
            <div data-testid="account-sheet" className="flex flex-col gap-3">
                <ActionNote error={error}/>
                <AccountBody id={id} owner={owner} token={token} areasUrl={areasUrl} statusUrl={statusUrl} reportCount={reportCount} onReports={onReports} onYourDays={onYourDays}
                             confirming={confirming} onSignOut={() => { onClose(); void onSignOut(); }} onAsk={() => setConfirming(true)}
                             onConfirm={erase} onCancel={() => setConfirming(false)}/>
            </div>
        </BottomSheet>
    );
}

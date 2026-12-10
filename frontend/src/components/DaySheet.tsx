import {useCallback, useEffect, useRef, useState, type ChangeEvent} from 'react'
import type maplibregl from 'maplibre-gl'
import {setToken} from '../day/auth'
import {CleanError, cleanDay, type CleanResult} from '../day/clean'
import {deleteAccount, deleteUpload, logout, myUploads, upload, type MyUpload} from '../day/client'
import {GpxError, MAX_BYTES, parseGpx} from '../day/gpx'
import {showPreview} from '../day/preview'
import {nearestResort, summarize, type DaySummary} from '../day/summary'
import {format, StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {ListGroup} from '../ui/List'
import {StatTile} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import {useOffline} from './OfflineChip'
import {useBackClose} from './useBackClose'

/** Every reason a file or an upload can be turned away, each with its plain message. */
export const REJECT_CODES = ['no_skiing', 'too_many_parts', 'too_long', 'not_gpx', 'doctype', 'too_large', 'upload_limit', 'full', 'sign_in'] as const
export type RejectCode = typeof REJECT_CODES[number]

const REJECT_KEY: Record<RejectCode, StringKey> = {
    no_skiing: 'day.reject.no_skiing', too_many_parts: 'day.reject.too_many_parts', too_long: 'day.reject.too_long',
    not_gpx: 'day.reject.not_gpx', doctype: 'day.reject.doctype', too_large: 'day.reject.too_large',
    upload_limit: 'day.reject.upload_limit', full: 'day.reject.full', sign_in: 'day.reject.sign_in',
};
/** Reader codes that have no message of their own say the nearest thing that is true. */
const ALIAS: Record<string, RejectCode> = {too_many_points: 'too_large', too_many_segments: 'too_many_parts', bad_point: 'not_gpx', no_time: 'not_gpx'};

export function rejectCode(code: string): RejectCode | null {
    if ((REJECT_CODES as readonly string[]).includes(code)) return code as RejectCode;
    return ALIAS[code] ?? null;
}

const LEFT_KEY: Record<string, StringKey> = {
    lifts: 'day.left.lifts', road: 'day.left.road', flat: 'day.left.flat', jumps: 'day.left.jumps',
};

export type DayView =
    | {kind: 'pick'}
    | {kind: 'checking'}
    | {kind: 'preview'; file: File; result: CleanResult; summary: DaySummary; sending: boolean; unconfirmed: boolean}
    | {kind: 'done'}
    | {kind: 'rejected'; code: RejectCode}
    | {kind: 'error'};

const PICK: DayView = {kind: 'pick'};

const hasPreview = (v: DayView): v is Extract<DayView, {kind: 'preview'}> => v.kind === 'preview';

/** The main part of the sheet, one state at a time. */
export function DayBody({view, onChoose}: {view: DayView; onChoose: () => void}) {
    const {t} = useLang();
    switch (view.kind) {
        case 'pick':
            return (
                <div className="flex flex-col gap-3">
                    <p className="m-0 text-body text-ink-2">{t('day.pickHint')}</p>
                    <Button full onClick={onChoose}>{t('day.pick')}</Button>
                    <p className="m-0 text-subhead text-ink-2">{t('day.checkedHere')}</p>
                </div>
            );
        case 'checking':
            return <p role="status" className="m-0 text-subhead text-ink-2">{t('day.checking')}</p>;
        case 'preview': {
            const s = view.summary;
            return (
                <div className="flex flex-col gap-3">
                    <h3 className="m-0 text-headline font-bold break-words">
                        {s.resort ? format(t('day.previewAt'), {resort: s.resort}) : t('day.preview')}
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                        <StatTile label={t('day.stat.descents')} value={String(s.descents)}/>
                        <StatTile label={t('day.stat.drop')} value={String(s.totalDrop)} unit="m"/>
                        <StatTile label={t('day.stat.longest')} value={String(s.longest)} unit="m"/>
                        <StatTile label={t('day.stat.steepest')} value={String(s.steepestAvg)} unit="%"/>
                    </div>
                    {view.result.leftOut.length > 0 && (
                        <p data-testid="day-left-out" className="m-0 text-subhead text-ink-2">
                            {format(t('day.leftOut'), {what: view.result.leftOut.map(c => LEFT_KEY[c] ? t(LEFT_KEY[c]) : c).join(', ')})}
                        </p>
                    )}
                    {view.unconfirmed && <p role="alert" className="m-0 text-subhead font-semibold text-warn">{t('day.unconfirmed')}</p>}
                </div>
            );
        }
        case 'done':
            return (
                <div className="flex flex-col gap-1">
                    <h3 className="m-0 text-headline font-bold">{t('day.done')}</h3>
                    <p className="m-0 text-body text-ink-2">{t('day.doneSub')}</p>
                </div>
            );
        case 'rejected':
            return (
                <div className="flex flex-col gap-3">
                    <p role="alert" className="m-0 text-body font-semibold text-danger">{t(REJECT_KEY[view.code])}</p>
                    <Button variant="secondary" full onClick={onChoose}>{t('day.another')}</Button>
                </div>
            );
        case 'error':
            return (
                <div className="flex flex-col gap-3">
                    <p role="alert" className="m-0 text-body font-semibold text-danger">{t('day.failed')}</p>
                    <Button variant="secondary" full onClick={onChoose}>{t('day.another')}</Button>
                </div>
            );
    }
}

/** The pinned footer: only a day to add has one. */
export function DayFooter({view, offline, onAdd, onChoose}: {view: DayView; offline: boolean; onAdd: () => void; onChoose: () => void}) {
    const {t} = useLang();
    if (!hasPreview(view)) return null;
    return (
        <div className="flex flex-col gap-2">
            {offline && <p data-testid="day-needs-net" className="m-0 text-subhead text-ink-2">{t('day.needNet')}</p>}
            <Button full disabled={offline || view.sending} onClick={onAdd}>{view.sending ? t('day.sending') : t('day.add')}</Button>
            <Button variant="secondary" full disabled={view.sending} onClick={onChoose}>{t('day.another')}</Button>
        </div>
    );
}

export type Mine = {status: 'loading'} | {status: 'error'} | {status: 'ready'; uploads: MyUpload[]};

/** The signed-in person's days, each with a Delete that asks first. */
export function YourDays({mine, confirmId, onAsk, onDelete, onCancel}: {
    mine: Mine; confirmId: string | null; onAsk: (id: string) => void; onDelete: (id: string) => void; onCancel: () => void;
}) {
    const {t} = useLang();
    return (
        <section data-testid="day-mine" className="flex flex-col gap-2">
            <h3 className="m-0 px-4 text-footnote font-semibold uppercase text-ink-2">{t('day.mine')}</h3>
            {mine.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
            {mine.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('day.mineError')}</p>}
            {mine.status === 'ready' && mine.uploads.length === 0 && <p className="m-0 text-subhead text-ink-2">{t('day.mineEmpty')}</p>}
            {mine.status === 'ready' && mine.uploads.length > 0 && (
                <ListGroup>
                    {mine.uploads.map(u => (
                        <div key={u.id} data-testid="day-mine-row" className="px-4 py-2 flex flex-col gap-2">
                            <div className="flex items-center gap-3 min-h-[44px]">
                                <div className="flex-1 min-w-0">
                                    <p className="m-0 text-body font-semibold break-words">{u.resort ?? t('day.preview')}</p>
                                    <p className="m-0 text-subhead text-ink-2">{u.added} · {format(t('day.descentsN'), {n: u.parts})}</p>
                                </div>
                                {confirmId !== u.id && <Button variant="destructive" small onClick={() => onAsk(u.id)}>{t('day.delete')}</Button>}
                            </div>
                            {confirmId === u.id && (
                                <div role="alert" className="flex flex-col gap-2">
                                    <p className="m-0 text-subhead text-ink-2">{t('day.deleteConfirm')}</p>
                                    <div className="flex gap-2">
                                        <Button variant="destructive-confirm" small onClick={() => onDelete(u.id)}>{t('day.deleteYes')}</Button>
                                        <Button variant="plain" small onClick={onCancel}>{t('day.keep')}</Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </ListGroup>
            )}
        </section>
    );
}

/** Sign out, and delete the whole account (which asks first and says what goes with it). */
export function AccountActions({confirming, onSignOut, onAsk, onConfirm, onCancel}: {
    confirming: boolean; onSignOut: () => void; onAsk: () => void; onConfirm: () => void; onCancel: () => void;
}) {
    const {t} = useLang();
    return (
        <div data-testid="day-account" className="flex flex-col gap-2">
            <Button variant="plain" full onClick={onSignOut}>{t('day.signOut')}</Button>
            {!confirming && <Button variant="destructive" full onClick={onAsk}>{t('day.deleteAccount')}</Button>}
            {confirming && (
                <div role="alert" className="flex flex-col gap-2">
                    <p className="m-0 text-subhead text-ink-2">{t('day.deleteAccountConfirm')}</p>
                    <Button variant="destructive-confirm" full onClick={onConfirm}>{t('day.deleteAccountYes')}</Button>
                    <Button variant="plain" full onClick={onCancel}>{t('day.keep')}</Button>
                </div>
            )}
        </div>
    );
}

interface DaySheetProps {
    open: boolean;
    onClose: () => void;
    token: string | null;
    /** The person must sign in before the day can be added; the preview is kept meanwhile. */
    onNeedSignIn: () => void;
    map: maplibregl.Map | null;
    /** Ski areas by name, as [lat, lon]. */
    resorts: Record<string, [number, number]>;
}

/** Add your day: pick a GPX, see it on the map from this phone alone, then add it to the map. */
export default function DaySheet({open, onClose, token, onNeedSignIn, map, resorts}: DaySheetProps) {
    const {t} = useLang();
    const offline = useOffline();
    const [view, setView] = useState<DayView>(PICK);
    const [mine, setMine] = useState<Mine>({status: 'loading'});
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const [confirmAccount, setConfirmAccount] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const run = useRef(0); // a newer pick (or a close) makes an older one's answer stale
    const alive = useRef(true);
    useEffect(() => () => { alive.current = false; run.current++; }, []);

    // Closing by the person (X, back, Cancel) forgets the day; moving to the sign-in sheet does not.
    const close = useCallback(() => {
        run.current++;
        setView(PICK); setConfirmId(null); setConfirmAccount(false);
        onClose();
    }, [onClose]);
    useBackClose(open, close);

    // The map shows the day while the sheet is open; the layer goes when it closes or unmounts.
    const shown = hasPreview(view) ? view.result.parts : null;
    useEffect(() => {
        if (!open || !map || !shown) return;
        return showPreview(map, shown);
    }, [open, map, shown]);

    const refresh = useCallback(async () => {
        if (!token) return;
        const r = await myUploads(token);
        if (!alive.current) return;
        if (r.ok) setMine({status: 'ready', uploads: r.data.uploads});
        else if (r.status === 401) { setToken(null); setMine({status: 'loading'}); }
        else setMine({status: 'error'});
    }, [token]);
    useEffect(() => { if (open && token) void refresh(); }, [open, token, refresh]);

    const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // the same file can be picked again
        if (!file) return;
        const mark = ++run.current;
        const fresh = () => alive.current && run.current === mark;
        if (file.size > MAX_BYTES) { setView({kind: 'rejected', code: 'too_large'}); return; }
        setView({kind: 'checking'});
        let text: string;
        try {
            const buf = await file.arrayBuffer();
            try { text = new TextDecoder('utf-8', {fatal: true}).decode(buf); }
            catch { if (fresh()) setView({kind: 'rejected', code: 'not_gpx'}); return; }
            const result = cleanDay(parseGpx(text));
            if (!fresh()) return;
            setView({kind: 'preview', file, result, summary: summarize(result, nearestResort(result, resorts)), sending: false, unconfirmed: false});
        } catch (err) {
            if (!fresh()) return;
            const code = err instanceof GpxError || err instanceof CleanError ? rejectCode(err.code) : null;
            setView(code ? {kind: 'rejected', code} : {kind: 'error'});
        }
    };

    const add = async () => {
        if (!hasPreview(view) || view.sending) return;
        if (!token) { onNeedSignIn(); return; }
        const sent = view;
        const mineRun = ++run.current;
        setView({...sent, sending: true, unconfirmed: false});
        const r = await upload(sent.file, token);
        if (!alive.current || run.current !== mineRun) return;
        if (r.ok) { setView({kind: 'done'}); void refresh(); return; }
        if (r.status === 'offline') {
            // It may have arrived: say so, look at the list, and let the person decide.
            setView({...sent, sending: false, unconfirmed: true});
            void refresh();
            return;
        }
        if (r.status === 401) { setToken(null); setView({...sent, sending: false, unconfirmed: false}); onNeedSignIn(); return; }
        const code = r.status === 429 ? 'upload_limit' : r.code ? rejectCode(r.code) : null;
        setView(code ? {kind: 'rejected', code} : {kind: 'error'});
    };

    const remove = async (id: string) => {
        if (!token) return;
        setConfirmId(null);
        const r = await deleteUpload(id, token);
        if (!alive.current) return;
        if (r.ok || r.status === 404) void refresh(); else setMine({status: 'error'});
    };
    const signOut = async () => {
        const t0 = token; // the token as it was, to tell the server
        setToken(null); // gone at once, whatever the server answers
        setMine({status: 'loading'});
        if (t0) await logout(t0);
    };
    const eraseAccount = async () => {
        if (!token) return;
        const r = await deleteAccount(token);
        if (!alive.current) return;
        if (r.ok) { setToken(null); setConfirmAccount(false); setMine({status: 'loading'}); }
        else setMine({status: 'error'});
    };

    const choose = () => input.current?.click();
    return (
        <BottomSheet open={open} onClose={close} kind="task" size="resizable" title={t('day.title')}
                     footer={hasPreview(view) ? <DayFooter view={view} offline={offline} onAdd={() => void add()} onChoose={choose}/> : undefined}>
            <div data-testid="day-sheet" className="flex flex-col gap-5 pb-2">
                <input ref={input} type="file" accept=".gpx,application/gpx+xml" className="hidden" data-testid="day-file" onChange={e => void onFile(e)}/>
                <DayBody view={view} onChoose={choose}/>
                {token && <YourDays mine={mine} confirmId={confirmId} onAsk={setConfirmId} onDelete={id => void remove(id)} onCancel={() => setConfirmId(null)}/>}
                {token && <AccountActions confirming={confirmAccount} onSignOut={() => void signOut()} onAsk={() => setConfirmAccount(true)}
                                          onConfirm={() => void eraseAccount()} onCancel={() => setConfirmAccount(false)}/>}
            </div>
        </BottomSheet>
    );
}

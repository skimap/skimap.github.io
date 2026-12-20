import {useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent} from 'react'
import type maplibregl from 'maplibre-gl'
import {setToken} from '../day/auth'
import {batchCounts, readDay} from '../day/batch'
import {loadResortCentres} from '../day/resortCentres'
import {rememberSent} from '../day/sentMemory'
import {batchRun, refreshAfter, shouldAutoResume, type BatchSnapshot} from '../day/batchRun'
import {deleteAccount, deleteUpload, logout, me, myUploads, upload, type MyUpload} from '../day/client'
import {afterAccountDelete, afterDelete, afterUpload, closeAction, createGuard, createLife, REJECT_CODES, rejectCode, type ActionError, type DayView, type PreviewView, type RejectCode} from '../day/dayState'
import {MAX_BYTES} from '../day/gpx'
import {pushOffOnSignOut} from '../day/push'
import {showPreview} from '../day/preview'
import {useTrackView} from './useTrackView'
import {countKey, format, StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {ListGroup} from '../ui/List'
import {StatTile} from '../ui/StatTile'
import BatchList from './BatchList'
import BottomSheet from './BottomSheet'
import {useOffline} from './OfflineChip'
import {REJECT_KEY} from './rejectKey'
import {useBackClose} from './useBackClose'

export {REJECT_CODES, rejectCode};
export type {DayView, RejectCode};

const LEFT_KEY: Record<string, StringKey> = {
    lifts: 'day.left.lifts', road: 'day.left.road', flat: 'day.left.flat', jumps: 'day.left.jumps',
};

const PICK: DayView = {kind: 'pick'};

const hasPreview = (v: DayView): v is PreviewView => v.kind === 'preview';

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
                    {view.serverError && <p role="alert" className="m-0 text-subhead font-semibold text-danger">{t('day.serverFailed')}</p>}
                </div>
            );
        }
        case 'done':
            return (
                <div className="flex flex-col gap-1">
                    <h3 className="m-0 text-headline font-bold">{t('day.done')}</h3>
                    <p data-testid="day-added" className="m-0 text-body font-semibold">{format(t(countKey(view.parts, 'day.addedOne', 'day.addedN')), {n: view.parts})}</p>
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

/** Every file of a batch has been dealt with: nothing is running, checking, or waiting to be added. */
export function batchFinished(batch: BatchSnapshot | null): boolean {
    return !!batch && !batch.running && !batch.checking && batchCounts(batch.items).ready === 0;
}

/** The pinned footer: a day to add has one, and so does a batch. */
export function DayFooter({view, batch, offline, asking = false, onAdd, onChoose, onMore, onSignIn, onDiscard, onKeep, onDone, onAddAnother}: {
    view: DayView; batch?: BatchSnapshot | null; offline: boolean; asking?: boolean; onAdd: () => void; onChoose: () => void; onMore?: () => void; onSignIn?: () => void;
    onDiscard?: () => void; onKeep?: () => void; onDone?: () => void; onAddAnother?: () => void;
}) {
    const {t} = useLang();
    if (batch) {
        const c = batchCounts(batch.items);
        const total = batch.items.length - c.leftOut;
        const n = Math.min(total, c.added + c.duplicate + c.failed + c.limit + 1);
        const canAdd = c.ready > 0 && !batch.running && (!batch.stop || batch.stop === 'offline');
        return (
            <div className="flex flex-col gap-2">
                {offline && (canAdd || batch.running) && <p data-testid="day-needs-net" className="m-0 text-subhead text-ink-2">{t('day.needNet')}</p>}
                {batch.checking ? <Button full disabled>{t('day.checking')}</Button>
                    : batch.running ? <Button full disabled>{format(t('day.batch.addingN'), {n, total})}</Button>
                    : batch.stop === 'sign_in' ? <Button full onClick={onSignIn}>{t('day.batch.signIn')}</Button>
                    : canAdd ? <Button full disabled={offline} onClick={onAdd}>{format(t(countKey(c.ready, 'day.batch.addOne', 'day.batch.addN')), {n: c.ready})}</Button>
                    : <>
                        <Button full onClick={onDone}>{t('day.finish')}</Button>
                        <Button variant="secondary" full onClick={onMore}>{t('day.batch.more')}</Button>
                    </>}
            </div>
        );
    }
    if (view.kind === 'done') {
        return (
            <div className="flex flex-col gap-2">
                <Button full onClick={onDone}>{t('day.finish')}</Button>
                <Button variant="secondary" full onClick={onAddAnother}>{t('day.addAnother')}</Button>
            </div>
        );
    }
    if (!hasPreview(view)) return null;
    if (asking) {
        return (
            <div role="alert" className="flex flex-col gap-2">
                <p className="m-0 text-body font-semibold">{t('day.discard')}</p>
                <Button variant="destructive-confirm" full onClick={onDiscard}>{t('day.discardYes')}</Button>
                <Button variant="plain" full onClick={onKeep}>{t('day.keep')}</Button>
            </div>
        );
    }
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
export function YourDays({mine, confirmId, onAsk, onDelete, onCancel, showingId = null, failedId = null, onShow}: {
    mine: Mine; confirmId: string | null; onAsk: (id: string) => void; onDelete: (id: string) => void; onCancel: () => void;
    showingId?: string | null; failedId?: string | null; onShow?: (id: string) => void;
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
                                    <p className="m-0 text-subhead text-ink-2">{u.added} · {format(t(countKey(u.parts, 'day.descentsOne', 'day.descentsN')), {n: u.parts})}</p>
                                </div>
                                {confirmId !== u.id && <Button variant="destructive" small onClick={() => onAsk(u.id)}>{t('day.delete')}</Button>}
                            </div>
                            {onShow && confirmId !== u.id && (
                                <div className="flex">
                                    <Button variant="secondary" small aria-pressed={showingId === u.id} onClick={() => onShow(u.id)}>{t(showingId === u.id ? 'day.hide' : 'day.show')}</Button>
                                </div>
                            )}
                            {failedId === u.id && <p role="alert" className="m-0 text-subhead text-danger">{t('day.showFailed')}</p>}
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

const ACTION_KEY = {delete: 'day.deleteFailed', account: 'day.accountFailed', sign_in: 'day.reject.sign_in',
    link: 'account.linkFailed', staff: 'account.staffAccount', google_taken: 'account.googleTaken', unsupported: 'day.signIn.unsupported', fresh: 'account.freshSignIn'} as const;

/** Says that a delete did not happen (or that the session ended); nothing when all is well. */
export function ActionNote({error}: {error: ActionError}) {
    const {t} = useLang();
    return error ? <p role="alert" data-testid="day-action-error" className="m-0 text-subhead font-semibold text-danger">{t(ACTION_KEY[error])}</p> : null;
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
    /** Day is on the sheet stack (maybe under the sign-in sheet): the day stays drawn on the map. */
    kept?: boolean;
    token: string | null;
    /** The person must sign in before the day can be added; the preview is kept meanwhile. */
    onNeedSignIn: () => void;
    map: maplibregl.Map | null;
    /** Ski areas by name, as [lat, lon]. */
    resorts: Record<string, [number, number]>;
}

/** Add your day: pick a GPX, see it on the map from this phone alone, then add it to the map. */
export default function DaySheet({open, kept = false, onClose, token, onNeedSignIn, map, resorts}: DaySheetProps) {
    const {t} = useLang();
    const offline = useOffline();
    const [view, setView] = useState<DayView>(PICK);
    const batch = useSyncExternalStore(batchRun.subscribe, batchRun.getSnapshot, () => null);
    const [mine, setMine] = useState<Mine>({status: 'loading'});
    const [actionError, setActionError] = useState<ActionError>(null);
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const [confirmAccount, setConfirmAccount] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const life = useRef(createLife());
    const guard = useRef(createGuard());
    // In the effect body, not at creation: StrictMode runs mount, cleanup, mount and the second must revive it.
    useEffect(() => { const l = life.current; l.mount(); return () => l.unmount(); }, []);

    const [askingRaw, setAsking] = useState(false);
    const asking = askingRaw && hasPreview(view) && !view.sending;
    // Closing by the person (X, back, Cancel) forgets the day; moving to the sign-in sheet does not.
    const discard = useCallback(() => {
        life.current.invalidate();
        setView(PICK); setConfirmId(null); setConfirmAccount(false); setActionError(null); setAsking(false);
        onClose();
    }, [onClose]);
    // A previewed day is not thrown away by one stray tap: the first close asks, Keep goes back to the day.
    const close = useCallback((): 'stay' | void => {
        const a = closeAction(view, {batch: !!batch, asking});
        if (a === 'ask') { setAsking(true); return 'stay'; }
        if (a === 'keep') { setAsking(false); return 'stay'; }
        discard();
    }, [view, batch, asking, discard]);
    useBackClose(open, close);

    // The map shows the day while the sheet is open or under the sign-in sheet; the layer goes when it closes or unmounts.
    const shown = hasPreview(view) ? view.result.parts : null;
    const visible = open || kept;
    useEffect(() => {
        if (!visible || !map || !shown) return;
        return showPreview(map, shown);
    }, [visible, map, shown]);
    // A day already added, shown from the server; never while a new day is previewed (they share the layer).
    const track = useTrackView(open && !shown, map, token);

    // Who the files are added for, so this phone can remember which of them are already on the map.
    const [account, setAccount] = useState<string | null>(null);
    useEffect(() => {
        setAccount(null);
        if (!token) return;
        let live = true;
        void me(token).then(r => { if (live && r.ok) setAccount(r.data.id); });
        return () => { live = false; };
    }, [token]);

    const refresh = useCallback(async () => {
        if (!token) return;
        const r = await myUploads(token);
        if (!life.current.alive()) return;
        if (r.ok) setMine({status: 'ready', uploads: r.data.uploads});
        else if (r.status === 401) { setToken(null); setMine({status: 'loading'}); }
        else setMine({status: 'error'});
    }, [token]);
    useEffect(() => { if (open && token) void refresh(); }, [open, token, refresh]);

    const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = ''; // the same file can be picked again
        if (files.length === 0 || batchRun.getSnapshot()) return; // a batch is on the sheet: no new pick
        if (files.length > 1) {
            // The batch replaces any day being previewed: its map layer goes with it.
            life.current.invalidate(); setView(PICK); setActionError(null); setAsking(false);
            void loadResortCentres().then(centres => batchRun.start(files, resorts, account, centres));
            return;
        }
        const file = files[0];
        const mark = life.current.begin();
        const fresh = () => life.current.current(mark);
        setActionError(null);
        if (file.size > MAX_BYTES) { setView({kind: 'rejected', code: 'too_large'}); return; }
        setView({kind: 'checking'});
        const read = await readDay(file, resorts, undefined, await loadResortCentres());
        if (!fresh()) return;
        if (!read.ok) { setView({kind: 'rejected', code: read.code}); return; }
        setView({kind: 'preview', file, result: read.result, summary: read.summary, sending: false, unconfirmed: false, serverError: false});
    };

    // The sign-in sheet opens when the batch itself asks for it (a 401, or Add while signed out); the batch carries on
    // by itself only after that, and only while this sheet is open. A sign-out the person chose just stops it.
    const lastStop = useRef<BatchSnapshot['stop']>(null);
    const stop = batch?.stop ?? null;
    const asked = batch?.asked ?? false;
    useEffect(() => {
        if (stop === 'sign_in' && asked && lastStop.current !== 'sign_in' && open && !token) onNeedSignIn();
        lastStop.current = stop;
    }, [stop, asked, open, token, onNeedSignIn]);
    useEffect(() => { if (shouldAutoResume(batch, token, open)) void batchRun.resume(token, account); }, [batch, token, open, account]);
    // When a batch ends, "Your days" is out of date.
    const prevBatch = useRef(batch);
    useEffect(() => { if (refreshAfter(prevBatch.current, batch)) void refresh(); prevBatch.current = batch; }, [batch, refresh]);

    const addBatch = () => { void batchRun.resume(token, account); };
    const signInForBatch = () => { batchRun.askSignIn(); onNeedSignIn(); };
    const another = () => { if (batchRun.clear()) input.current?.click(); };

    const add = () => {
        if (!hasPreview(view) || view.sending) return;
        if (!token) { onNeedSignIn(); return; }
        const sent = view;
        void guard.current.run(async () => {
            const mark = life.current.begin();
            setView({...sent, sending: true, unconfirmed: false, serverError: false});
            const r = await upload(sent.file, token);
            if (r.ok || (r.status === 409 && r.code === 'duplicate')) rememberSent(account, sent.file);
            if (!life.current.current(mark)) return;
            const o = afterUpload(sent, r);
            setView(o.view);
            if (o.clearToken) setToken(null);
            if (o.refresh) void refresh();
            if (o.needSignIn) onNeedSignIn();
        });
    };

    const settle = (o: {actionError: ActionError; clearToken: boolean; refresh: boolean}) => {
        setActionError(o.actionError);
        if (o.clearToken) { setToken(null); setMine({status: 'loading'}); setConfirmAccount(false); }
        if (o.refresh) void refresh();
    };
    const remove = (id: string) => {
        if (!token) return;
        if (track.showingId === id) track.hide(); // a deleted day leaves the map too
        void guard.current.run(async () => {
            setConfirmId(null); setActionError(null);
            const r = await deleteUpload(id, token);
            if (life.current.alive()) settle(afterDelete(r));
        });
    };
    const signOut = async () => {
        const t0 = token;
        const off = t0 ? pushOffOnSignOut(t0) : Promise.resolve(); // needs the token: finish before logging out
        setToken(null); // gone at once, whatever the server answers
        setMine({status: 'loading'}); setActionError(null);
        if (t0) { await off; await logout(t0); }
    };
    const eraseAccount = () => {
        if (!token) return;
        void guard.current.run(async () => {
            setActionError(null);
            const r = await deleteAccount(token);
            if (!life.current.alive()) return;
            const o = afterAccountDelete(r);
            if (o.actionError === null) setConfirmAccount(false);
            settle(o);
        });
    };

    const choose = () => input.current?.click();
    const addAnother = () => { life.current.invalidate(); setView(PICK); input.current?.click(); };
    const finished = view.kind === 'done' || batchFinished(batch);
    return (
        <BottomSheet open={open} onClose={close} kind="task" size="resizable" memory="day" title={t('day.title')} cancelLabel={finished ? t('sheet.close') : undefined}
                     footer={batch || hasPreview(view) || view.kind === 'done'
                         ? <DayFooter view={view} batch={batch} offline={offline} asking={asking} onAdd={batch ? addBatch : add} onChoose={choose} onMore={another} onSignIn={signInForBatch}
                                      onDiscard={discard} onKeep={() => setAsking(false)} onDone={close} onAddAnother={addAnother}/>
                         : undefined}>
            <div data-testid="day-sheet" className="flex flex-col gap-5 pb-2">
                <input ref={input} type="file" accept=".gpx,application/gpx+xml" multiple className="hidden" data-testid="day-file" onChange={e => void onFile(e)}/>
                {batch ? <BatchList snapshot={batch} onRetry={i => void batchRun.retry(i, token)}/> : <DayBody view={view} onChoose={choose}/>}
                <ActionNote error={actionError}/>
                {token && <YourDays mine={mine} confirmId={confirmId} onAsk={setConfirmId} onDelete={remove} onCancel={() => setConfirmId(null)}
                    showingId={track.showingId} failedId={track.failedId} onShow={id => void track.toggle(id)}/>}
                {token && <AccountActions confirming={confirmAccount} onSignOut={() => void signOut()} onAsk={() => setConfirmAccount(true)}
                                          onConfirm={eraseAccount} onCancel={() => setConfirmAccount(false)}/>}
            </div>
        </BottomSheet>
    );
}

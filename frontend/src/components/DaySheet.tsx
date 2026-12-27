import {useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode} from 'react'
import type maplibregl from 'maplibre-gl'
import {setToken} from '../day/auth'
import {anyBadDay, batchCounts, readDay} from '../day/batch'
import {loadResortCentres} from '../day/resortCentres'
import {rememberSent} from '../day/sentMemory'
import {batchRun, refreshAfter, shouldAutoResume, type BatchSnapshot} from '../day/batchRun'
import {refreshPace, setMine as setDayMine} from '../day/pace'
import {deleteUpload, hideUpload, me, myUploads, upload, type MyUpload} from '../day/client'
import {dayOk, localToday} from '../day/dayDate'
import {afterDelete, afterHide, afterUpload, closeAction, createGuard, createLife, REJECT_CODES, rejectCode, type ActionError, type DayView, type PreviewView, type RejectCode} from '../day/dayState'
import {showPreview} from '../day/preview'
import {fileAccept} from '../day/fileAccept'
import {unpack} from '../day/recording'
import {countKey, format, StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import Modal from '../ui/Modal'
import {PrivacyLink} from '../ui/PrivacyLink'
import {StatTile} from '../ui/StatTile'
import BatchList from './BatchList'
import BottomSheet from './BottomSheet'
import DayDateField from './DayDateField'
import GpxHelp from './GpxHelp'
import InAppNote from './InAppNote'
import {useOffline} from './OfflineChip'
import {REJECT_KEY} from './rejectKey'
import {DaysList} from './DayTiles'
import {MyAreasButton} from './MyAreasSheet'
import {TellOffer} from './TellDays'
import {SignInBody} from './SignInSheet'
import {useBackClose} from './useBackClose'

export {REJECT_CODES, rejectCode};
export type {DayView, RejectCode};

const LEFT_KEY: Record<string, StringKey> = {
    lifts: 'day.left.lifts', road: 'day.left.road', flat: 'day.left.flat', jumps: 'day.left.jumps',
};

const PICK: DayView = {kind: 'pick'};

const hasPreview = (v: DayView): v is PreviewView => v.kind === 'preview';

/** The main part of the sheet, one state at a time. */
export function DayBody({view, onChoose, onDay = noop}: {view: DayView; onChoose: () => void; onDay?: (day: string) => void}) {
    const {t} = useLang();
    switch (view.kind) {
        case 'pick':
            return (
                <div className="flex flex-col items-center gap-3 text-center">
                    <p className="hidden sm:block m-0 text-body text-ink-2">
                        {t('day.drop')}{' '}
                        <button type="button" onClick={onChoose} className="p-0 min-h-[28px] bg-transparent border-none cursor-pointer text-body font-semibold text-accent-text underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">{t('day.chooseFiles')}</button>
                    </p>
                    <Button full onClick={onChoose} className="sm:hidden">{t('day.chooseGpx')}</Button>
                    <p className="m-0 text-subhead text-ink-2">{t('day.checkedHere')}</p>
                </div>
            );
        case 'checking':
            return <p role="status" className="m-0 text-subhead text-ink-2">{t('day.checking')}</p>;
        case 'preview': {
            const s = view.summary;
            return (
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                        <h3 className="m-0 text-headline font-bold break-words">
                            {s.resort ? format(t('day.previewAt'), {resort: s.resort}) : t('day.preview')}
                        </h3>
                        <p data-testid="day-found" className="m-0 text-body font-semibold text-accent-text">{format(t(countKey(s.descents, 'day.foundOne', 'day.foundN')), {n: s.descents})}</p>
                    </div>
                    <DayDateField day={view.day} detected={view.detected} today={localToday()} locked={view.sending} onChange={onDay}/>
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
                    <p data-testid="day-public" className="m-0 text-footnote text-ink-2">{t('day.publicNote')} <PrivacyLink/></p>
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
                    {view.dateLost && <p role="alert" className="m-0 text-subhead font-semibold text-warn">{t('day.dateLost')}</p>}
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
export function DayFooter({view, batch, offline, asking = false, onAdd, onChoose, onMore, onSignIn, onDiscard, onKeep, onDone, onAddAnother, offer}: {
    view: DayView; batch?: BatchSnapshot | null; offline: boolean; asking?: boolean; onAdd: () => void; onChoose: () => void; onMore?: () => void; onSignIn?: () => void;
    onDiscard?: () => void; onKeep?: () => void; onDone?: () => void; onAddAnother?: () => void;
    /** Shown once a day has been added. */
    offer?: ReactNode;
}) {
    const {t} = useLang();
    if (batch) {
        const c = batchCounts(batch.items);
        const total = batch.items.length - c.leftOut;
        const n = Math.min(total, c.added + c.duplicate + c.failed + c.limit + 1);
        const canAdd = c.ready > 0 && !batch.running && (!batch.stop || batch.stop === 'offline');
        const badDay = canAdd && anyBadDay(batch.items, localToday());
        return (
            <div className="flex flex-col gap-2">
                {badDay && <p role="alert" className="m-0 text-subhead font-semibold text-danger">{t('day.dateBad')}</p>}
                {offline && (canAdd || batch.running) && <p data-testid="day-needs-net" className="m-0 text-subhead text-ink-2">{t('day.needNet')}</p>}
                {batch.checking ? <Button full disabled>{t('day.checking')}</Button>
                    : batch.running ? <Button full disabled>{format(t('day.batch.addingN'), {n, total})}</Button>
                    : batch.stop === 'sign_in' ? <Button full onClick={onSignIn}>{t('day.batch.signIn')}</Button>
                    : canAdd ? <Button full disabled={offline || badDay} onClick={onAdd}>{format(t(countKey(c.ready, 'day.batch.addOne', 'day.batch.addN')), {n: c.ready})}</Button>
                    : <>
                        <Button full onClick={onDone}>{t('day.finish')}</Button>
                        <Button variant="secondary" full onClick={onMore}>{t('day.batch.more')}</Button>
                        {c.added > 0 && offer}
                    </>}
            </div>
        );
    }
    if (view.kind === 'done') {
        return (
            <div className="flex flex-col gap-2">
                <Button full onClick={onDone}>{t('day.finish')}</Button>
                <Button variant="secondary" full onClick={onAddAnother}>{t('day.addAnother')}</Button>
                {offer}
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
            <Button full disabled={offline || view.sending || !dayOk(view.day, localToday())} onClick={onAdd}>{view.sending ? t('day.sending') : t('day.add')}</Button>
            <Button variant="secondary" full disabled={view.sending} onClick={onChoose}>{t('day.another')}</Button>
        </div>
    );
}


export type Mine = {status: 'loading'} | {status: 'error'} | {status: 'ready'; uploads: MyUpload[]};

const ACTION_KEY = {delete: 'day.deleteFailed', hide: 'day.hideFailed', account: 'day.accountFailed', sign_in: 'day.reject.sign_in',
    link: 'account.linkFailed', staff: 'account.staffAccount', google_taken: 'account.googleTaken', unsupported: 'day.signIn.unsupported', fresh: 'account.freshSignIn',
    last_sign_in: 'account.lastSignIn', passkey: 'account.passkeyFailed', others: 'account.passkeyFailed'} as const;

/** Says that a delete did not happen (or that the session ended); nothing when all is well. */
export function ActionNote({error}: {error: ActionError}) {
    const {t} = useLang();
    return error ? <p role="alert" data-testid="day-action-error" className="m-0 text-subhead font-semibold text-danger">{t(ACTION_KEY[error])}</p> : null;
}

interface FlowProps {
    /** The days are on screen: the list is read and a batch may carry on. */
    open: boolean;
    /** Day is on the sheet stack (maybe under the sign-in): the day being added stays drawn on the map. */
    kept?: boolean;
    token: string | null;
    onNeedSignIn: () => void;
    /** The person's own close (X, Done, Esc): forgets the day being added. */
    onClose: () => void;
    map: maplibregl.Map | null;
    /** Ski areas by name, as [lat, lon]. */
    resorts: Record<string, [number, number]>;
    /** The day being added is drawn on the map (true) or gone from it, so the map can step back behind it. */
    onDrawn?: (drawn: boolean) => void;
}

/** Everything the pick, check, preview and add flow and the list of days hold, for a sheet, a window or a tab to show. */
export function useDayFlow({open, kept = false, token, onNeedSignIn, onClose, map, resorts, onDrawn = noop}: FlowProps) {
    const offline = useOffline();
    const [view, setView] = useState<DayView>(PICK);
    const batch = useSyncExternalStore(batchRun.subscribe, batchRun.getSnapshot, () => null);
    const [mine, setMine] = useState<Mine>({status: 'loading'});
    const [actionError, setActionError] = useState<ActionError>(null);
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const [menuId, setMenuId] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const life = useRef(createLife());
    const guard = useRef(createGuard());
    // In the effect body, not at creation: StrictMode runs mount, cleanup, mount and the second must revive it.
    useEffect(() => { const l = life.current; l.mount(); return () => l.unmount(); }, []);

    const [askingRaw, setAsking] = useState(false);
    const asking = askingRaw && hasPreview(view) && !view.sending;
    // Closing by the person (X, back, Cancel) forgets the day; moving to the sign-in does not.
    const discard = useCallback(() => {
        life.current.invalidate();
        setView(PICK); setConfirmId(null); setMenuId(null); setActionError(null); setAsking(false);
        if (batchFinished(batchRun.getSnapshot())) batchRun.clear(); // the next visit starts with an empty box
        onClose();
    }, [onClose]);
    // A previewed day is not thrown away by one stray tap: the first close asks, Keep goes back to the day.
    const close = useCallback((): 'stay' | void => {
        const a = closeAction(view, {batch: !!batch, asking});
        if (a === 'ask') { setAsking(true); return 'stay'; }
        if (a === 'keep') { setAsking(false); return 'stay'; }
        discard();
    }, [view, batch, asking, discard]);

    // The map shows the day while it is open or under the sign-in; the layer goes when it closes or unmounts.
    const shown = hasPreview(view) ? view.result.parts : null;
    const visible = open || kept;
    useEffect(() => {
        if (!visible || !map || !shown) return;
        const remove = showPreview(map, shown);
        onDrawn(true);
        return () => { remove(); onDrawn(false); };
    }, [visible, map, shown, onDrawn]);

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
    useEffect(() => { if (!token) setMine({status: 'loading'}); }, [token]);

    const takeFiles = async (picked: File[]) => {
        if (picked.length === 0 || batchRun.getSnapshot()) return; // a batch is on the screen: no new pick
        const mark = life.current.begin();
        const fresh = () => life.current.current(mark);
        setActionError(null);
        setView({kind: 'checking'});
        const files = await unpack(picked);
        if (!fresh() || batchRun.getSnapshot()) return;
        if (files.length > 1) {
            // The batch replaces any day being previewed: its map layer goes with it.
            life.current.invalidate(); setView(PICK); setAsking(false);
            void loadResortCentres().then(centres => batchRun.start(files, resorts, account, centres));
            return;
        }
        const file = files[0];
        const read = await readDay(file, resorts, undefined, await loadResortCentres());
        if (!fresh()) return;
        if (!read.ok) { setView({kind: 'rejected', code: read.code}); return; }
        setView({kind: 'preview', file: read.file, ...(read.file !== file && {picked: file}), result: read.result, summary: read.summary, sending: false, unconfirmed: false, serverError: false,
            day: read.date ?? '', detected: read.date});
    };

    // The sign-in opens when the batch itself asks for it (a 401, or Add while signed out); the batch carries on
    // by itself only after that, and only while this is open. A sign-out the person chose just stops it.
    const lastStop = useRef<BatchSnapshot['stop']>(null);
    const stop = batch?.stop ?? null;
    const asked = batch?.asked ?? false;
    useEffect(() => {
        if (stop === 'sign_in' && asked && lastStop.current !== 'sign_in' && open && !token) onNeedSignIn();
        lastStop.current = stop;
    }, [stop, asked, open, token, onNeedSignIn]);
    useEffect(() => { if (shouldAutoResume(batch, token, open)) void batchRun.resume(token, account); }, [batch, token, open, account]);
    // When a batch ends, the list of days is out of date.
    const prevBatch = useRef(batch);
    useEffect(() => { if (refreshAfter(prevBatch.current, batch)) void refresh(); prevBatch.current = batch; }, [batch, refresh]);

    const choose = () => input.current?.click();
    const addBatch = () => { void batchRun.resume(token, account); };
    const signInForBatch = () => { batchRun.askSignIn(); onNeedSignIn(); };
    const another = () => { if (batchRun.clear()) choose(); };

    // Add was pressed while signed out: once signed in, the day goes without a second press.
    const wantsAdd = useRef(false);
    const add = () => {
        if (!hasPreview(view) || view.sending || !dayOk(view.day, localToday())) return;
        if (!token) { wantsAdd.current = true; onNeedSignIn(); return; }
        wantsAdd.current = false;
        const sent = view;
        void guard.current.run(async () => {
            const mark = life.current.begin();
            setView({...sent, sending: true, unconfirmed: false, serverError: false});
            const r = await upload(sent.file, token, sent.day);
            if (r.ok || (r.status === 409 && r.code === 'duplicate')) rememberSent(account, sent.picked ?? sent.file);
            if (!life.current.current(mark)) return;
            const o = afterUpload(sent, r);
            setView(o.view);
            if (o.clearToken) setToken(null);
            if (o.refresh) void refresh();
            if (o.needSignIn) { wantsAdd.current = true; onNeedSignIn(); }
        });
    };

    useEffect(() => {
        if (!hasPreview(view)) wantsAdd.current = false;
        else if (wantsAdd.current && open) {
            if (token) add();
            else wantsAdd.current = false; // came back without signing in
        }
    }, [view, token, open]); // eslint-disable-line react-hooks/exhaustive-deps

    /** The person corrects the date of the day being added. */
    const setDay = (day: string) => setView(v => hasPreview(v) && !v.sending ? {...v, day} : v);

    const settle = (o: {actionError: ActionError; clearToken: boolean; refresh: boolean}) => {
        setActionError(o.actionError);
        if (o.clearToken) { setToken(null); setMine({status: 'loading'}); }
        if (o.refresh) void refresh();
    };
    const remove = (id: string) => {
        if (!token) return;
        void guard.current.run(async () => {
            setConfirmId(null); setActionError(null);
            const r = await deleteUpload(id, token);
            if (r.ok) void refreshPace(token, true);
            if (life.current.alive()) settle(afterDelete(r));
        });
    };
    /** Takes a day off the public map, or puts it back; the list is read again after. */
    const hide = (id: string, hidden: boolean) => {
        if (!token) return;
        void guard.current.run(async () => {
            setActionError(null);
            const r = await hideUpload(token, id, hidden);
            if (life.current.alive()) settle(afterHide(r));
        });
    };

    /** Somebody else's recording does not count for the person's speed. */
    const own = (id: string, isMine: boolean) => {
        if (!token) return;
        void guard.current.run(async () => {
            setActionError(null);
            const r = await setDayMine(token, id, isMine);
            if (r.ok) void refreshPace(token, true);
            if (life.current.alive()) settle(afterHide(r));
        });
    };

    const addAnother = () => { life.current.invalidate(); setView(PICK); choose(); };
    const finished = view.kind === 'done' || batchFinished(batch);
    const footer = batch || hasPreview(view) || view.kind === 'done'
        ? <DayFooter view={view} batch={batch} offline={offline} asking={asking} onAdd={batch ? addBatch : add} onChoose={choose} onMore={another} onSignIn={signInForBatch}
                     onDiscard={discard} onKeep={() => setAsking(false)} onDone={close} onAddAnother={addAnother}
                     offer={token ? <TellOffer token={token}/> : undefined}/>
        : undefined;
    return {view, batch, mine, actionError, confirmId, setConfirmId, menuId, setMenuId, input, close, takeFiles, choose, footer, finished,
        remove, hide, own, setDay, setBatchDay: batchRun.setDay, retry: (i: number) => void batchRun.retry(i, token)};
}
export type DayFlow = ReturnType<typeof useDayFlow>;

/** A day being checked or previewed keeps the sheet at its medium height so the map shows it; otherwise the sheet is full screen. */
export function daySheetSize(view: DayView): 'resizable' | 'full' {
    return view.kind === 'checking' || view.kind === 'preview' ? 'resizable' : 'full';
}

/** The box at the top: files can be dropped on it or chosen, and the day being added shows inside it. */
export function DropZone({onFiles, locked, children}: {onFiles: (files: File[]) => void; locked: boolean; children: ReactNode}) {
    const [over, setOver] = useState(false);
    const accepts = (e: DragEvent) => !locked && Array.from(e.dataTransfer.types).includes('Files');
    return (
        <div data-testid="day-drop" onDragOver={e => { if (accepts(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
             onDrop={e => { setOver(false); if (accepts(e)) { e.preventDefault(); onFiles(Array.from(e.dataTransfer.files)); } }}
             className={`flex flex-col gap-3 p-4 rounded-tile border-2 border-dashed ${over ? 'border-accent bg-accent-tint' : 'border-separator bg-surface'}`}>
            {children}
        </div>
    );
}

/** The window's, tab's and phone sheet's body: the drop zone with the add flow in it, then the filters and the day tiles. */
export function YourDaysBody({flow, token, onShowDay, onAreas, onNeedSignIn, inlineFooter, linkGone = false}: {
    flow: DayFlow; token: string | null; onShowDay: (id: string, label: string) => void; onNeedSignIn: () => void;
    /** Shows all their ski areas on the map; not while a day is being added. */
    onAreas?: (days: MyUpload[]) => void;
    /** A notification's link named a day that is not there any more. */
    linkGone?: boolean;
    /** The add and discard buttons sit in the drop zone (a window); otherwise the sheet pins them. */
    inlineFooter: boolean;
}) {
    const {t} = useLang();
    const {view, batch, mine} = flow;
    const busy = !!batch || hasPreview(view) || view.kind === 'done';
    return (
        <div data-testid="day-sheet" className="flex flex-col gap-5 pb-2">
            <input ref={flow.input} type="file" accept={fileAccept(navigator.userAgent)} multiple className="hidden" data-testid="day-file"
                   onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void flow.takeFiles(files); }}/>
            <InAppNote/>
            {linkGone && <p role="alert" className="m-0 text-body font-semibold text-warn">{t('day.linkGone')}</p>}
            <DropZone onFiles={files => void flow.takeFiles(files)} locked={!!batch}>
                {batch ? <BatchList snapshot={batch} onRetry={flow.retry} onDay={flow.setBatchDay}/> : <DayBody view={view} onChoose={flow.choose} onDay={flow.setDay}/>}
                <ActionNote error={flow.actionError}/>
                {inlineFooter && flow.footer}
            </DropZone>
            {!busy && <GpxHelp/>}
            {token ? (
                <>
                    {mine.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
                    {mine.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('day.mineError')}</p>}
                    {mine.status === 'ready' && onAreas && !batch && !hasPreview(view) && <MyAreasButton days={mine.uploads} onClick={() => onAreas(mine.uploads)}/>}
                    {mine.status === 'ready' && (
                        <DaysList days={mine.uploads} confirmId={flow.confirmId} menuId={flow.menuId} onShow={onShowDay} onMenu={flow.setMenuId}
                                  onHide={flow.hide} onMine={flow.own} onAsk={flow.setConfirmId} onDelete={flow.remove} onCancel={() => flow.setConfirmId(null)}/>
                    )}
                </>
            ) : !busy && (
                <div data-testid="day-signin-prompt" className="flex flex-col items-start gap-2">
                    <p className="m-0 text-subhead text-ink-2">{t('day.signInPrompt')}</p>
                    <Button variant="secondary" onClick={onNeedSignIn}>{t('account.signIn')}</Button>
                </div>
            )}
        </div>
    );
}

/** The ski days as a tab of the account window: the same body, with its own flow. */
export function DaysPanel({active, token, map, resorts, onNeedSignIn, onShowDay, onAreas, onDrawn}: {
    active: boolean; token: string | null; map: maplibregl.Map | null; resorts: Record<string, [number, number]>;
    onNeedSignIn: () => void; onShowDay: (id: string, label: string) => void; onAreas?: (days: MyUpload[]) => void; onDrawn?: (drawn: boolean) => void;
}) {
    const flow = useDayFlow({open: active, token, onNeedSignIn, onClose: noop, map, resorts, onDrawn});
    return <YourDaysBody flow={flow} token={token} onShowDay={onShowDay} onAreas={onAreas} onNeedSignIn={onNeedSignIn} inlineFooter/>;
}
const noop = () => {};

interface DaySheetProps {
    open: boolean;
    onClose: () => void;
    /** Day is on the sheet stack (maybe under the sign-in): the day being added stays drawn on the map. */
    kept?: boolean;
    token: string | null;
    /** The person must sign in before the day can be added; the preview is kept meanwhile. */
    onNeedSignIn: () => void;
    map: maplibregl.Map | null;
    /** Ski areas by name, as [lat, lon]. */
    resorts: Record<string, [number, number]>;
    /** From 640 px: a window. Otherwise a full-screen sheet. */
    wide?: boolean;
    /** Wide only: the sign-in for the day shows inside the window, over the kept preview. */
    signingIn?: boolean;
    onSignedIn?: () => void;
    onCloseSignIn?: () => void;
    /** A tile was chosen: the window closes and the day is drawn on the map. */
    onShowDay?: (id: string, label: string) => void;
    /** All their ski areas on the map. */
    onAreas?: (days: MyUpload[]) => void;
    /** A notification's link named a day that is not there any more. */
    linkGone?: boolean;
    /** The day being added is drawn on the map (true) or gone from it. */
    onDrawn?: (drawn: boolean) => void;
    /** Files that came from the phone's Share menu: taken like picked ones, once. */
    shared?: File[] | null;
}

/** Your ski days: add a day (pick a GPX, see it on the map from this phone alone, then add it) and see the days added. */
export default function DaySheet({open, kept = false, onClose, token, onNeedSignIn, map, resorts, wide = false, signingIn = false, onSignedIn = noop, onCloseSignIn = noop, onShowDay = noop, onAreas, linkGone, onDrawn, shared = null}: DaySheetProps) {
    const {t} = useLang();
    const flow = useDayFlow({open, kept, token, onNeedSignIn, onClose, map, resorts, onDrawn});
    const {takeFiles} = flow;
    useEffect(() => { if (shared) void takeFiles(shared); }, [shared]); // eslint-disable-line react-hooks/exhaustive-deps
    // The window and the sheet each own their Back entry.
    useBackClose(open && !wide, flow.close);
    const body = <YourDaysBody flow={flow} token={token} onShowDay={onShowDay} onAreas={onAreas} onNeedSignIn={onNeedSignIn} inlineFooter={wide} linkGone={linkGone}/>;
    if (wide) {
        return (
            <Modal open={open || signingIn} onClose={signingIn ? onCloseSignIn : flow.close} title={signingIn ? t('day.signIn.title') : t('day.mine')} testId="day-window">
                {signingIn ? <div className="max-w-[420px] mx-auto"><SignInBody onSignedIn={onSignedIn}/></div> : body}
            </Modal>
        );
    }
    return (
        <BottomSheet open={open} onClose={flow.close} size={daySheetSize(flow.view)} memory="day" title={t('day.title')} footer={flow.footer}>
            {body}
        </BottomSheet>
    );
}

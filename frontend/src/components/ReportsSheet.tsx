import {useCallback, useEffect, useRef, useState} from 'react';
import {setToken} from '../day/auth';
import {admin, adminAction, adminTrack, decideName, deleteUpload, type AdminAction, type AdminView, type NameDecision, type RecentUpload, type ReportedItem, type TrackAction} from '../day/client';
import {createGuard, createLife} from '../day/dayState';
import {personLabel} from '../day/person';
import {noteReported, toReview} from '../day/owner';
import {afterAdminAction, type AdminProblem} from '../day/reportState';
import {countKey, format, StringKey, useLang} from '../i18n';
import {Button} from '../ui/Button';
import {ListGroup} from '../ui/List';
import type {LatLon} from '../route/graph';
import BottomSheet from './BottomSheet';
import NameIdeas from './NameIdeas';
import {useBackClose} from './useBackClose';

const REASON_KEY: Record<string, StringKey> = {
    not_skiing: 'report.reason.not_skiing', gps_error: 'report.reason.gps_error', wrong_place: 'report.reason.wrong_place',
    duplicate: 'report.reason.duplicate', wrong_steepness: 'report.reason.wrong_steepness', not_a_run: 'report.reason.not_a_run',
    other: 'report.reason.other',
};

export type Loaded = {status: 'loading'} | {status: 'error'} | {status: 'ready'; view: AdminView};

const PROBLEM_KEY: Record<AdminProblem, StringKey> = {action: 'reports.actionFailed', sign_in: 'reports.signIn'};

/** "GPS error × 2, Wrong place × 1" */
export function reasonCounts(reasons: Record<string, number>, t: (k: StringKey) => string): string {
    return Object.entries(reasons).map(([r, n]) => `${REASON_KEY[r] ? t(REASON_KEY[r]) : r} × ${n}`).join(', ');
}

/** The upload a reported part belongs to: its id without the trailing "-<n>". */
export const uploadOfPart = (target: string) => target.replace(/-\d+$/, '');
/** Reported rows and Recent rows can name the same upload, so they confirm under different keys. */
export const reportedKey = (target: string) => `r:${target}`;

function ConfirmDelete({onDelete, onCancel}: {onDelete: () => void; onCancel: () => void}) {
    const {t} = useLang();
    return (
        <div role="alert" className="flex flex-col gap-2">
            <p className="m-0 text-subhead text-ink-2">{t('reports.deleteConfirm')}</p>
            <div className="flex gap-2">
                <Button variant="destructive-confirm" small onClick={onDelete}>{t('reports.deleteYes')}</Button>
                <Button variant="plain" small onClick={onCancel}>{t('reports.keep')}</Button>
            </div>
        </div>
    );
}

/** Shows the track on the map. The pressed button says "Stop showing", not "Hide", which would be taken for the
 * moderation actions that hide a track from everyone's map. */
function ShowButton({id, label, showingId, onShow}: {id: string; label: string; showingId: string | null; onShow?: (id: string, label: string) => void}) {
    const {t} = useLang();
    if (!onShow) return null;
    return <Button variant="secondary" small aria-pressed={showingId === id} onClick={() => onShow(id, label)}>{t(showingId === id ? 'day.stopShowing' : 'day.show')}</Button>;
}

function ReportedRow({item, busy, confirming, onAct, onAsk, onDelete, onCancel, showingId, onShow}: {
    item: ReportedItem; busy: boolean; confirming: boolean; onAct: (id: string, a: AdminAction) => void;
    onAsk: () => void; onDelete: () => void; onCancel: () => void; showingId: string | null; onShow?: (id: string, label: string) => void;
}) {
    const {t} = useLang();
    const flags = [item.hidden ? t('reports.hidden') : null, item.official ? t('reports.official') : null].filter(Boolean).join(', ');
    const descent = item.kind === 'descent';
    const who = personLabel(item.person, t);
    return (
        <div data-testid="reports-reported-row" className="px-4 py-2 flex flex-col gap-2">
            <div className="min-h-[44px] flex flex-col justify-center">
                <p className="m-0 text-body font-semibold break-words">{t(descent ? 'reports.descent' : 'reports.segment')} {who ? `· ${who}` : item.target}{flags && ` (${flags})`}</p>
                <p className="m-0 text-subhead text-ink-2">{reasonCounts(item.reasons, t)}</p>
            </div>
            {!confirming && (
                <div className="flex flex-wrap gap-2">
                    {descent ? <>
                        <ShowButton id={item.target} label={item.target} showingId={showingId} onShow={onShow}/>
                        <Button variant="secondary" small disabled={busy} onClick={() => onAct(item.target, 'restore')}>{t('reports.restore')}</Button>
                        <Button variant="secondary" small disabled={busy} onClick={() => onAct(item.target, 'official')}>{t('reports.makeOfficial')}</Button>
                        <Button variant="destructive" small disabled={busy} onClick={onAsk}>{t('reports.delete')}</Button>
                    </> : (
                        <Button variant="secondary" small disabled={busy} onClick={() => onAct(item.target, 'restore')}>{t('reports.done')}</Button>
                    )}
                </div>
            )}
            {confirming && <ConfirmDelete onDelete={onDelete} onCancel={onCancel}/>}
        </div>
    );
}

function RecentRow({u, busy, confirming, onAsk, onDelete, onCancel, onAct, showingId, onShow}: {
    u: RecentUpload; busy: boolean; confirming: boolean; onAsk: () => void; onDelete: () => void; onCancel: () => void;
    onAct: (id: string, a: AdminAction) => void; showingId: string | null; onShow?: (id: string, label: string) => void;
}) {
    const {t} = useLang();
    const flags = [u.hidden ? t('reports.hidden') : null, u.official ? t('reports.official') : null].filter(Boolean).join(', ');
    return (
        <div data-testid="reports-recent-row" className="px-4 py-2 flex flex-col gap-2">
            <div className="min-h-[44px] flex flex-col justify-center">
                <p className="m-0 text-body font-semibold break-words">{u.resort ?? u.season} · {format(t(countKey(u.parts, 'day.descentsOne', 'day.descentsN')), {n: u.parts})}{flags && ` (${flags})`}</p>
                <p className="m-0 text-subhead text-ink-2 break-words">{u.resort ? `${u.season} · ${u.added}` : u.added}</p>
            </div>
            {!confirming && (
                <div className="flex flex-wrap gap-2">
                    <ShowButton id={u.id} label={u.added} showingId={showingId} onShow={onShow}/>
                    {/* An older server does not say what is hidden or official: then both are offered. */}
                    {u.hidden !== false && <Button variant="secondary" small disabled={busy} onClick={() => onAct(u.id, 'restore')}>{t('reports.restore')}</Button>}
                    {!u.official && <Button variant="secondary" small disabled={busy} onClick={() => onAct(u.id, 'official')}>{t('reports.makeOfficial')}</Button>}
                    <Button variant="destructive" small disabled={busy} onClick={onAsk}>{t('reports.delete')}</Button>
                </div>
            )}
            {confirming && <ConfirmDelete onDelete={onDelete} onCancel={onCancel}/>}
        </div>
    );
}

/** The owner's two lists. */
/** A reported track: a visitor's upload ("day-<id>") or an archive file, with the owner's four decisions. */
function TrackRow({item, busy, confirming, onTrack, onAsk, onDelete, onCancel, showingId, onShow}: {
    item: ReportedItem; busy: boolean; confirming: boolean; onTrack: (target: string, a: TrackAction) => void;
    onAsk: () => void; onDelete: () => void; onCancel: () => void; showingId: string | null; onShow?: (id: string, label: string) => void;
}) {
    const {t} = useLang();
    const archive = item.archive ?? !item.target.startsWith('day-');
    const flags = [item.hidden ? t('reports.hidden') : null, !archive && item.official ? t('reports.official') : null].filter(Boolean).join(', ');
    const who = personLabel(item.person, t);
    const act = (a: TrackAction) => () => onTrack(item.target, a);
    return (
        <div data-testid="reports-reported-row" className="px-4 py-2 flex flex-col gap-2">
            <div className="min-h-[44px] flex flex-col justify-center">
                <p className="m-0 text-body font-semibold break-words">{who ?? `${t(archive ? 'reports.archive' : 'reports.track')} ${item.target}`}{flags && ` (${flags})`}</p>
                <p className="m-0 text-subhead text-ink-2">{reasonCounts(item.reasons, t)}</p>
            </div>
            {!confirming && (
                <div className="flex flex-wrap gap-2">
                    {!archive && <ShowButton id={item.target.slice(4)} label={item.target} showingId={showingId} onShow={onShow}/>}
                    {item.hidden
                        ? <Button variant="secondary" small disabled={busy} onClick={act('restore')}>{t('reports.restore')}</Button>
                        : <Button variant="secondary" small disabled={busy} onClick={act('hide')}>{t('reports.hide')}</Button>}
                    {!archive && <Button variant="secondary" small disabled={busy} onClick={act('official')}>{t('reports.makeOfficial')}</Button>}
                    <Button variant="secondary" small disabled={busy} onClick={act('dismiss')}>{t('reports.dismiss')}</Button>
                    {!archive && <Button variant="destructive" small disabled={busy} onClick={onAsk}>{t('reports.delete')}</Button>}
                </div>
            )}
            {confirming && <ConfirmDelete onDelete={onDelete} onCancel={onCancel}/>}
        </div>
    );
}

export function ReportsBody({data, problem, busy, confirmId, onAct, onTrack = () => {}, onName = () => {}, onAsk, onDelete, onCancel, showingId = null, onShow, onShowPlace}: {
    data: Loaded; problem: AdminProblem | null; busy: boolean; confirmId: string | null; showingId?: string | null; onShow?: (id: string, label: string) => void;
    onAct: (id: string, a: AdminAction) => void; onTrack?: (target: string, a: TrackAction) => void;
    onName?: (d: NameDecision) => void; onShowPlace?: (at: LatLon, label: string) => void;
    onAsk: (id: string) => void; onDelete: (id: string) => void; onCancel: () => void;
}) {
    const {t} = useLang();
    return (
        <div data-testid="reports-sheet" className="flex flex-col gap-5 pb-2">
            {data.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
            {data.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('reports.loadFailed')}</p>}
            {problem && <p role="alert" data-testid="reports-problem" className="m-0 text-subhead font-semibold text-danger">{t(PROBLEM_KEY[problem])}</p>}
            {data.status === 'ready' && <>
                {data.view.disk_low && <p role="alert" data-testid="reports-disk-low" className="m-0 text-subhead font-semibold text-danger">{t('reports.diskLow')}</p>}
                <ListGroup label={t('reports.reported')}>
                    {data.view.reported.length === 0
                        ? <p className="m-0 px-4 py-3 text-subhead text-ink-2">{t('reports.none')}</p>
                        : data.view.reported.map(i => i.kind === 'track' ? (
                            <TrackRow key={`${i.kind}:${i.target}`} item={i} busy={busy} confirming={confirmId === reportedKey(i.target)}
                                      onTrack={onTrack} onAsk={() => onAsk(reportedKey(i.target))} onDelete={() => onDelete(i.target.slice(4))}
                                      onCancel={onCancel} showingId={showingId} onShow={onShow}/>
                        ) : (
                            <ReportedRow key={`${i.kind}:${i.target}`} item={i} busy={busy} confirming={confirmId === reportedKey(i.target)}
                                         onAct={onAct} onAsk={() => onAsk(reportedKey(i.target))} onDelete={() => onDelete(uploadOfPart(i.target))} onCancel={onCancel}
                                         showingId={showingId} onShow={onShow}/>
                        ))}
                </ListGroup>
                <NameIdeas names={data.view.names} named={data.view.named} busy={busy} onDecide={onName} onShowPlace={onShowPlace}/>
                <ListGroup label={t('reports.recent')}>
                    {data.view.recent.length === 0
                        ? <p className="m-0 px-4 py-3 text-subhead text-ink-2">{t('reports.noneRecent')}</p>
                        : data.view.recent.map(u => (
                            <RecentRow key={u.id} u={u} busy={busy} confirming={confirmId === u.id} onAsk={() => onAsk(u.id)}
                                       onDelete={() => onDelete(u.id)} onCancel={onCancel} onAct={onAct}
                                       showingId={showingId} onShow={onShow}/>
                        ))}
                </ListGroup>
            </>}
        </div>
    );
}

/** The map's shared track view (SkiMap's `useTrackView`), so a track shown from the reports outlives this panel: the
 * window docks, closes or becomes a sheet and the track stays drawn, with its chip in the status line. */
export interface ReportsTrack {
    showingId: string | null;
    failedId: string | null;
    /** Show this upload (or hide it again when it is the one shown); `label` names it in the status line. */
    onShow: (id: string, label: string) => void;
    /** A deleted upload leaves the map too. */
    onStop: () => void;
    /** Puts a pin on the place a suggested name is for. */
    onShowPlace?: (at: LatLon, label: string) => void;
}

interface ReportsPanelProps {
    /** Loads the lists while true. */
    open: boolean;
    token: string | null;
    track: ReportsTrack;
}

/** The last list, kept so the panel does not flash "Loading" when the window docks or comes back (a refresh follows). */
let lastView: {token: string; view: AdminView} | null = null;

/** The owner's lists with their actions, for a sheet or a window to hold. */
export function ReportsPanel({open, token, track}: ReportsPanelProps) {
    const {t} = useLang();
    const [data, setData] = useState<Loaded>(() => lastView && lastView.token === token ? {status: 'ready', view: lastView.view} : {status: 'loading'});
    const [problem, setProblem] = useState<AdminProblem | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmId, setConfirmId] = useState<string | null>(null);
    const life = useRef(createLife());
    const guard = useRef(createGuard());
    useEffect(() => { const l = life.current; l.mount(); return () => l.unmount(); }, []);

    const load = useCallback(async () => {
        if (!token) return;
        const r = await admin(token);
        if (!life.current.alive()) return;
        if (r.ok) { lastView = {token, view: r.data}; setData({status: 'ready', view: r.data}); setProblem(null); noteReported(token, toReview(r.data)); }
        else if (r.status === 401) { lastView = null; setToken(null); setProblem('sign_in'); }
        else setData(d => d.status === 'ready' ? d : {status: 'error'}); // a failed refresh keeps the list
    }, [token]);
    useEffect(() => { if (open && token) { setConfirmId(null); void load(); } }, [open, token, load]);

    const run = (fn: () => Promise<ReturnType<typeof afterAdminAction>>) => {
        void guard.current.run(async () => {
            setBusy(true); setProblem(null); setConfirmId(null);
            try {
                const o = await fn();
                if (!life.current.alive()) return;
                setProblem(o.problem);
                if (o.clearToken) { lastView = null; setToken(null); }
                if (o.refresh) await load();
            } finally { if (life.current.alive()) setBusy(false); }
        });
    };
    const act = (id: string, a: AdminAction) => { if (token) run(async () => afterAdminAction(await adminAction(id, a, token))); };
    const decide = (target: string, a: TrackAction) => { if (token) run(async () => afterAdminAction(await adminTrack(target, a, token))); };
    const name = (d: NameDecision) => { if (token) run(async () => afterAdminAction(await decideName(d, token))); };
    const remove = (id: string) => {
        if (track.showingId === id || track.showingId?.startsWith(id + '-')) track.onStop(); // a deleted day leaves the map too
        if (token) run(async () => afterAdminAction(await deleteUpload(id, token))); };

    return (
        <>
            <ReportsBody data={data} problem={problem} busy={busy} confirmId={confirmId} onAct={act} onTrack={decide} onName={name} onShowPlace={track.onShowPlace} onAsk={setConfirmId}
                         onDelete={remove} onCancel={() => setConfirmId(null)} showingId={track.showingId} onShow={track.onShow}/>
            {track.failedId && <p role="alert" className="m-0 px-4 text-subhead text-danger">{t('day.showFailed')}</p>}
        </>
    );
}

interface ReportsSheetProps {
    open: boolean;
    onClose: () => void;
    token: string | null;
    track: ReportsTrack;
}

/** What visitors reported, the names they suggested and the latest uploads, with Restore, Mark official and Delete upload. */
export default function ReportsSheet({open, onClose, token, track}: ReportsSheetProps) {
    const {t} = useLang();
    useBackClose(open, onClose);
    return (
        <BottomSheet open={open} onClose={onClose} kind="info" size="resizable" memory="reports" title={t('reports.title')}>
            <ReportsPanel open={open} token={token} track={track}/>
        </BottomSheet>
    );
}

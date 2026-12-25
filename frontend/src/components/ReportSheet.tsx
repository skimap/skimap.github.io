import {useCallback, useEffect, useRef, useState} from 'react';
import {setToken} from '../day/auth';
import {report} from '../day/client';
import {createGuard, createLife} from '../day/dayState';
import {afterReport, isVisitorTrack, REASONS, type ReportKind, type ReportProblem} from '../day/reportState';
import {StringKey, useLang} from '../i18n';
import {Button} from '../ui/Button';
import {ListGroup} from '../ui/List';
import {radioKeys, radioTab} from '../ui/radioKeys';
import BottomSheet from './BottomSheet';
import {useOffline} from './OfflineChip';
import {useBackClose} from './useBackClose';

const REASON_KEY: Record<string, StringKey> = {
    not_skiing: 'report.reason.not_skiing', gps_error: 'report.reason.gps_error', wrong_place: 'report.reason.wrong_place',
    duplicate: 'report.reason.duplicate', wrong_steepness: 'report.reason.wrong_steepness', not_a_run: 'report.reason.not_a_run',
    other: 'report.reason.other',
};

const PROBLEM_KEY: Record<ReportProblem, StringKey> = {
    already_reported: 'report.err.already_reported', report_limit: 'report.err.report_limit', not_reportable: 'report.err.not_reportable',
    sign_in: 'report.err.sign_in', offline: 'report.err.offline', failed: 'report.err.failed',
};

/** The reasons as radio rows, or the thanks once the report is in. */
export function ReportBody({kind, target, reason, onPick, done, queued = false, problem}: {
    kind: ReportKind; target?: string; queued?: boolean; reason: string | null; onPick: (r: string) => void; done: boolean; problem: ReportProblem | null;
}) {
    const {t} = useLang();
    if (done) {
        const thanks: StringKey = queued ? 'report.done.trackQueued' : kind === 'descent' ? 'report.done.descent'
            : kind === 'track' ? (target && isVisitorTrack(target) ? 'report.done.track' : 'report.done.trackQueued')
            : 'report.done.segment';
        return <p role="status" data-testid="report-done" className="m-0 text-body font-semibold">{t(thanks)}</p>;
    }
    return (
        <div data-testid="report-sheet" className="flex flex-col gap-3">
            <ListGroup>
                <div role="radiogroup" aria-label={t('report.title')} onKeyDown={radioKeys}>
                    {REASONS[kind].map((r, i) => (
                        <button key={r} type="button" role="radio" aria-checked={reason === r} tabIndex={radioTab(reason === r, i === 0, reason !== null)} data-testid={`report-reason-${r}`}
                                onClick={() => onPick(r)}
                                className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                            <span className={`shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center ${reason === r ? 'border-accent-text' : 'border-field-border'}`} aria-hidden="true">
                                {reason === r && <span className="w-2.5 h-2.5 rounded-full bg-accent-text"/>}
                            </span>
                            <span className="flex-1 min-w-0 text-body font-semibold">{t(REASON_KEY[r])}</span>
                        </button>
                    ))}
                </div>
            </ListGroup>
            {problem && <p role="alert" data-testid="report-problem" className="m-0 text-subhead font-semibold text-danger">{t(PROBLEM_KEY[problem])}</p>}
        </div>
    );
}

/** The pinned footer: Send (disabled until a reason is chosen, with the line saying so), or Close once sent. */
export function ReportFooter({reason, sending, done, offline, onSend, onClose}: {
    reason: string | null; sending: boolean; done: boolean; offline: boolean; onSend: () => void; onClose: () => void;
}) {
    const {t} = useLang();
    if (done) return <Button full onClick={onClose}>{t('report.close')}</Button>;
    return (
        <div className="flex flex-col gap-2">
            {reason === null && <p data-testid="report-pick" className="m-0 text-subhead text-ink-2">{t('report.pick')}</p>}
            {offline && <p className="m-0 text-subhead text-ink-2">{t('report.err.offline')}</p>}
            <Button full disabled={reason === null || sending || offline} onClick={onSend}>{sending ? t('report.sending') : t('report.send')}</Button>
        </div>
    );
}

interface ReportSheetProps {
    open: boolean;
    onClose: () => void;
    kind: ReportKind;
    /** The part id of a descent, the key of a segment, or a track's name ("day-<upload>" or an archive file's). */
    target: string;
    token: string | null;
    onNeedSignIn: () => void;
    /** Called when a report took something off the map, so this phone hides it at once. */
    onReported?: (kind: ReportKind, target: string) => void;
}

/** "What's wrong with it?" for a track, a descent or a segment. */
export default function ReportSheet({open, onClose, kind, target, token, onNeedSignIn, onReported}: ReportSheetProps) {
    const {t} = useLang();
    const offline = useOffline();
    const [reason, setReason] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [done, setDone] = useState(false);
    const [queued, setQueued] = useState(false);
    const [problem, setProblem] = useState<ReportProblem | null>(null);
    const life = useRef(createLife());
    const guard = useRef(createGuard());
    useEffect(() => { const l = life.current; l.mount(); return () => l.unmount(); }, []);

    const close = useCallback(() => {
        life.current.invalidate();
        setReason(null); setSending(false); setDone(false); setProblem(null);
        onClose();
    }, [onClose]);
    useBackClose(open, close);

    const send = () => {
        if (reason === null || sending) return;
        if (!token) { onNeedSignIn(); return; }
        const chosen = reason;
        void guard.current.run(async () => {
            const mark = life.current.begin();
            setSending(true); setProblem(null);
            const r = await report(kind, target, chosen, token);
            if (!life.current.current(mark)) return;
            setSending(false);
            const o = afterReport(r);
            if (o.clearToken) setToken(null);
            setProblem(o.problem);
            if (o.done) { setQueued(o.queued === true); setDone(true); if (!o.queued) onReported?.(kind, target); }
            else if (o.problem === 'sign_in') onNeedSignIn();
        });
    };

    return (
        <BottomSheet open={open} onClose={close} kind="task" title={t('report.title')}
                     footer={<ReportFooter reason={reason} sending={sending} done={done} offline={offline} onSend={send} onClose={close}/>}>
            <ReportBody kind={kind} target={target} reason={reason} onPick={setReason} done={done} queued={queued} problem={problem}/>
        </BottomSheet>
    );
}

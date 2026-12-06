import {useEffect, useState} from 'react'
import {format, useLang} from '../i18n'
import {pisteColor} from '../legend'
import {dropText, GRADE_COLORS, loadSegmentStats, percentText, SegmentStats, showVerdict, tiltText, verdictKey} from '../map/segments'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

interface SegmentSheetProps {
    /** URL of segments.json */
    statsUrl: string;
    id: string | null;
    onClose: () => void;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: SegmentStats };

function Tile({label, value, swatch}: { label: string; value: string; swatch: string }) {
    return (
        <div className="rounded-xl bg-[#f3f5f9] px-3 py-2 flex flex-col gap-0.5 min-w-0">
            <span className="text-sm text-[#4a5263]">{label}</span>
            <span className="flex items-center gap-2">
                <i className="w-3.5 h-7 rounded shrink-0" style={{background: swatch}} aria-hidden="true"/>
                <b className="text-[28px] leading-none font-bold tabular-nums">{value}</b>
            </span>
        </div>
    );
}

function Grade({label, grade}: { label: string; grade: 0 | 1 | 2 }) {
    return (
        <span className="flex flex-col items-center gap-1 min-w-[64px]">
            <i className="w-9 h-9 rounded-full border-2 border-white shadow-[0_0_0_1px_#c9cfda]" style={{background: GRADE_COLORS[grade]}} aria-hidden="true"/>
            <span className="text-[13px] text-[#4a5263]">{label}</span>
        </span>
    );
}

/** A cross-section looking downhill: the edge the ground falls toward is drawn lower. The slope is
 * exaggerated so even a few percent can be seen, and capped so a steep one still fits. */
function TiltGlyph({tilt, left, right, label}: { tilt: number; left: string; right: string; label: string }) {
    const lift = Math.max(6, Math.min(Math.abs(tilt) / 25, 1) * 22);
    const [yl, yr] = tilt > 0 ? [26 - lift / 2, 26 + lift / 2] : [26 + lift / 2, 26 - lift / 2];
    return (
        <svg data-testid="tilt-glyph" role="img" aria-label={label} viewBox="0 0 150 64" width="150" height="64" className="shrink-0">
            <polygon points={`16,${yl} 134,${yr} 134,52 16,52`} fill="#e3e9f3"/>
            <line x1="16" y1={yl} x2="134" y2={yr} stroke="#141a26" strokeWidth="3" strokeLinecap="round"/>
            <circle cx="16" cy={yl} r="4.5" fill="#141a26"/>
            <circle cx="134" cy={yr} r="4.5" fill="#141a26"/>
            <text x="16" y="63" textAnchor="middle" fontSize="13" fontWeight="700" fill="#4a5263">{left}</text>
            <text x="134" y="63" textAnchor="middle" fontSize="13" fontWeight="700" fill="#4a5263">{right}</text>
        </svg>
    );
}

/** The numbers of one segment, below the title. */
export function SegmentBody({s}: { s: SegmentStats }) {
    const {t} = useLang();
    const tilt = tiltText(s);
    const drop = dropText(s);
    const edge = (side: 'left' | 'right') => t(side === 'left' ? 'seg.leftEdge' : 'seg.rightEdge');
    const tiltSentence = tilt?.key === 'seg.tilt'
        ? format(t('seg.tilt'), {pct: tilt.pct!, side: t(tilt.side === 'left' ? 'seg.left' : 'seg.right')})
        : null;
    return <>
        <div className="grid grid-cols-2 gap-2.5">
            <Tile label={t('seg.avg')} value={percentText(s.avg, s.rough)} swatch={s.avg === null ? '#c9cfda' : pisteColor(s.avg)}/>
            <Tile label={t('seg.max')} value={percentText(s.max, s.rough)} swatch={s.max === null ? '#c9cfda' : pisteColor(s.max)}/>
        </div>
        {s.rough && <p className="m-0 text-[14px] font-semibold text-[#8a5a00]">{t('seg.rough')}</p>}
        {showVerdict(s) && (
            <div className="flex items-center gap-3">
                <div className="flex items-start gap-1 shrink-0">
                    {s.signed !== null && <>
                        <Grade label={t('seg.signed')} grade={s.signed}/>
                        <span className="mt-1.5 text-[22px] leading-9 text-[#4a5263]" aria-hidden="true">→</span>
                    </>}
                    <Grade label={t('seg.measured')} grade={s.measured!}/>
                </div>
                <p className="m-0 text-[16px] font-semibold leading-snug">{t(verdictKey(s))}</p>
            </div>
        )}
        {tilt?.key === 'seg.tilt' && (
            <div className="flex items-center gap-3">
                <TiltGlyph tilt={s.tilt!} left={edge('left')[0].toUpperCase()} right={edge('right')[0].toUpperCase()}
                           label={tiltSentence!}/>
                <div className="min-w-0">
                    <p className="m-0 text-[16px] font-semibold leading-snug">{tiltSentence}</p>
                    {drop && <p className="m-0 mt-1 text-[14px] text-[#4a5263] leading-snug">
                        {format(t('seg.drop'), {side: edge(drop.side), m: drop.m, other: edge(drop.other)})}
                    </p>}
                </div>
            </div>
        )}
        {tilt?.key === 'seg.level' && <p className="m-0 text-[16px] font-semibold">{t('seg.level')}</p>}
        {s.passes > 0 && <p data-testid="seg-passes" className="m-0 text-[13px] text-[#6b7280]">{format(t('seg.passes'), {n: s.passes})}</p>}
    </>;
}

/** Numbers for one tapped segment of the slope surface. */
export default function SegmentSheet({statsUrl, id, onClose}: SegmentSheetProps) {
    const {t} = useLang();
    const [state, setState] = useState<State>({status: 'loading'});
    useBackClose(id !== null, onClose);
    useEffect(() => {
        if (id === null) return;
        let live = true;
        setState({status: 'loading'});
        loadSegmentStats(statsUrl)
            .then(all => {
                const stats = all[id];
                if (live) setState(stats ? {status: 'ready', stats} : {status: 'error'});
            })
            .catch(() => { if (live) setState({status: 'error'}); });
        return () => { live = false; };
    }, [statsUrl, id]);

    const s = state.status === 'ready' ? state.stats : null;
    const len = s ? format(t('seg.long'), {len: `${Math.round(s.len)} m`}) : null;
    const sub = s && (s.k !== null && s.n !== null ? `${format(t('seg.of'), {k: s.k, n: s.n})} · ${len}` : len);
    return (
        <BottomSheet open={id !== null} onClose={onClose} label={t('seg.title')}>
            <div className="flex flex-col gap-3" data-testid="segment-sheet">
                <div className="pr-14 min-h-[44px]">
                    <h2 className="m-0 text-[22px] leading-tight font-bold break-words">{s?.run ?? t('seg.title')}</h2>
                    {sub && <p className="m-0 mt-0.5 text-[15px] text-[#4a5263]">{sub}</p>}
                </div>
                {state.status === 'loading' && <p role="status" className="m-0 text-[15px] text-[#4a5263]">{t('sheet.loading')}</p>}
                {state.status === 'error' && <p role="alert" className="m-0 text-[15px] text-[#b81f24]">{t('sheet.error')}</p>}
                {s && <SegmentBody s={s}/>}
            </div>
        </BottomSheet>
    );
}

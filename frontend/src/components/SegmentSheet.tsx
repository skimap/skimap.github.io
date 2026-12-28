import {useEffect, useRef, useState} from 'react'
import type {SegmentTrack} from '../day/reportState'
import {countKey, format, type StringKey, useLang} from '../i18n'
import {pisteColor, RISE_COLOR} from '../legend'
import {formatDate} from '../map/descents'
import {isOld, winterName} from '../map/freshness'
import type {SheetBox} from '../map/keepInView'
import {runTitle} from '../map/runTitle'
import {compassKey, dropText, GRADE_COLORS, gradeOf, loadSegmentStats, percentText, roughKey, SegmentStats, showVerdict, stretchOf, TILT_COLOR,
    tiltText, verdictKey, WAY_SHAPES, WAY_SIZE, type WayShape} from '../map/segments'
import {Button} from '../ui/Button'
import {ChevronIcon} from '../ui/icons'
import {ListGroup} from '../ui/List'
import {StatTile} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import {cardFooter, type RoutePlaceActions} from './RouteHereButton'
import {type CardStatus, StatusNote} from './ResortStatus'
import {useBackClose} from './useBackClose'

interface SegmentSheetProps {
    /** URL of segments.json */
    statsUrl: string;
    id: string | null;
    onClose: () => void;
    /** The tracks behind a segment's descent ids (from the descent stats); absent while they are loading. */
    tracksFor?: (ids: number[]) => SegmentTrack[];
    /** Given only while the day server is on: opens the report sheet for one of those tracks. */
    onReport?: (track: string) => void;
    /** The descent ids of the track the owner is looking at; an empty array clears the highlight. */
    onShowTrack?: (ids: number[]) => void;
    /** True while the card is only covered (by the report sheet): the shown track stays on the map. */
    kept?: boolean;
    /** Descent ids already reported (hidden): a row with only those has nothing to show. */
    hidden?: number[];
    /** The latest winter among a segment's descent ids; absent while the descent stats are loading. */
    lastWinterFor?: (ids: number[]) => number | null;
    /** Plans the way to the tapped point; absent on a map without routes. */
    onRouteHere?: () => void;
    /** While a route is planned. */
    place?: RoutePlaceActions;
    onBox?: (box: SheetBox | null) => void;
    /** What is open (status/useStatus.ts), and the official runs under the section. */
    status?: CardStatus;
    lines?: string[];
}

/** True when a row has descents and every one is hidden (reported). A row without ids is not. */
export const fullyHidden = (ids: number[], hidden: number[]) => ids.length > 0 && ids.every(id => hidden.includes(id));

/** Which track row is shown on the map, and the descent ids that puts on it. */
export interface ShowState { showing: string | null; ids: number[] }
export type ShowEvent = { kind: 'toggle'; track: string | null; tracks: SegmentTrack[] } | { kind: 'reset' };
const NOTHING: ShowState = {showing: null, ids: []};

/** One step of the show/hide toggle: one track at a time, tapping the shown one (or null) hides it, and
 *  a reset (another segment, or the card closed) hides everything. A track with no ids still toggles. */
export function showStep(state: ShowState, e: ShowEvent): ShowState {
    if (e.kind === 'reset' || e.track === null || e.track === state.showing) return NOTHING;
    return {showing: e.track, ids: e.tracks.find(r => r.track === e.track)?.ids ?? []};
}

const STRETCH_KEYS = ['seg.stretch0', 'seg.stretch1', 'seg.stretch2'] as const

const MAX_TRACKS = 20
/** A short, stable tag from a track name ("day-3f9a2c..." gives "3f9a2c"). */
const shortId = (track: string) => track.replace(/^day-/, '').slice(0, 6)

/** The swatch of a number that is not known: the neutral field border. */
const UNKNOWN_SWATCH = 'var(--field-border)'

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: SegmentStats };

const GRADE_NAME: Record<0 | 1 | 2, StringKey> = {0: 'resort.blue', 1: 'resort.red', 2: 'resort.black'};

function Grade({label, grade}: { label: string; grade: 0 | 1 | 2 }) {
    const {t} = useLang();
    return (
        <span className="flex flex-col items-center gap-1 min-w-[64px]">
            <i className="w-9 h-9 rounded-full border-2 border-surface shadow-[0_0_0_1px_var(--separator)]" style={{background: GRADE_COLORS[grade]}} aria-hidden="true"/>
            <span className="text-footnote text-ink-2">{label}</span>
            <span className="text-footnote font-semibold text-ink">{t(GRADE_NAME[grade])}</span>
        </span>
    );
}

/** The map's tilt mark: the way down the middle, arrows to the side the ground falls to. */
function TiltMark({side}: { side: 'left' | 'right' }) {
    const [tail, tip, back] = side === 'right' ? [14, 22, 19] : [10, 2, 5];
    const arrows = [7, 17].map(y => `M${tail} ${y}H${tip}M${back} ${y - 3}L${tip} ${y}L${back} ${y + 3}`).join('');
    return (
        <svg data-testid="tilt-mark" viewBox="0 0 24 24" width="28" height="28" className="shrink-0" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={side === 'right' ? 'M8 3v18' : 'M16 3v18'} className="stroke-ink" strokeWidth="2"/>
            <path d={arrows} className="stroke-ink" strokeWidth="4"/>
            <path d={arrows} stroke={TILT_COLOR} strokeWidth="2"/>
        </svg>
    );
}

/** The map's travel icon, turned to the compass word beside it (the nearest eighth of a turn). */
function WayIcon({shape, heading}: { shape: WayShape; heading: number }) {
    const turn = (Math.round(heading / 45) * 45) % 360;
    return (
        <svg data-testid={`way-${shape}`} viewBox={`0 0 ${WAY_SIZE} ${WAY_SIZE}`} width="28" height="28" className="shrink-0 fill-ink" aria-hidden="true" style={{transform: `rotate(${turn}deg)`}}>
            <polygon points={WAY_SHAPES[shape].join(' ')}/>
        </svg>
    );
}

/** The card's title: an uphill stretch or a flat area says so, else the run's name. */
export function segmentTitle(s: SegmentStats | null, t: (key: StringKey) => string): string {
    if (s?.up !== undefined) return t('seg.uphill');
    if (s?.kind === 'hub') return t('seg.flatArea');
    return s?.run ? runTitle(s.run, t) : t('seg.title');
}

/** The line under the title: the section's place in its run and its length; a flat area has no place. */
export function segmentSubtitle(s: SegmentStats | null, t: (key: StringKey) => string): string | undefined {
    if (!s) return undefined;
    const len = format(t('seg.long'), {len: `${Math.round(s.len)} m`});
    if (s.kind === 'hub' || s.k === null || s.n === null) return len;
    return `${format(t('seg.of'), {k: s.k, n: s.n})} · ${len}`;
}

/** The numbers of one segment, below the title. `verdict`: also how its steepness compares with its sign. */
export function SegmentBody({s, winter = null, now = new Date(), verdict = true}: { s: SegmentStats; winter?: number | null; now?: Date; verdict?: boolean }) {
    const {t} = useLang();
    const tilt = tiltText(s);
    const drop = dropText(s);
    const stretch = stretchOf(s);
    const rough = roughKey(s);
    const edge = (side: 'left' | 'right') => t(side === 'left' ? 'seg.leftEdge' : 'seg.rightEdge');
    // An uphill stretch has no steepness to show and no grade to judge.
    const uphill = s.up !== undefined;
    const hub = s.kind === 'hub', link = s.kind === 'link';
    // A link is skied both ways: its steepness has no sign.
    const unsigned = (v: number | null) => link && v !== null ? Math.abs(v) : v;
    const avg = unsigned(s.avg), max = unsigned(s.max);
    const way: WayShape = link ? 'two' : uphill ? 'chevron' : 'arrow';
    return <>
        <div className={`grid gap-2.5 ${hub && !uphill ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {uphill ? <>
                <StatTile label={t('seg.length')} value={`${Math.round(s.len)} m`}/>
                <StatTile label={t('seg.climb')} value={`${s.up} m`} swatch={RISE_COLOR}/>
            </> : <>
                <StatTile label={t('seg.avg')} value={percentText(avg, s.rough)} swatch={avg === null ? UNKNOWN_SWATCH : pisteColor(avg)}/>
                {!hub && <StatTile label={t('seg.max')} value={percentText(max, s.rough)} swatch={max === null ? UNKNOWN_SWATCH : pisteColor(max)}/>}
            </>}
        </div>
        {rough && <p className="m-0 text-subhead font-semibold text-warn">{t(rough)}</p>}
        {verdict && !uphill && showVerdict(s) && (
            <div className="flex items-center gap-3">
                <div className="flex items-start gap-1 shrink-0">
                    {s.signed !== null && <>
                        <Grade label={t('seg.signed')} grade={s.signed}/>
                        <span className="mt-1.5 text-metric-sm text-ink-2" aria-hidden="true">→</span>
                    </>}
                    <Grade label={t('seg.onAverage')} grade={gradeOf(Math.abs(s.avg!))}/>
                </div>
                <div className="min-w-0">
                    <p className="m-0 text-callout font-semibold leading-snug">{format(t(verdictKey(s)), {n: s.steps})}</p>
                    {stretch && <p className="m-0 mt-1 text-subhead text-ink-2">{format(t(STRETCH_KEYS[stretch.grade]), {pct: stretch.pct})}</p>}
                </div>
            </div>
        )}
        {!hub && Number.isFinite(s.heading) && (
            <div className="flex items-center gap-3" data-testid="seg-direction">
                <WayIcon shape={way} heading={s.heading}/>
                <div className="min-w-0">
                    <p className="m-0 text-footnote text-ink-2">{t('seg.direction')}</p>
                    <p className="m-0 text-callout font-semibold leading-snug">{t(link ? 'seg.bothWays' : compassKey(s.heading))}</p>
                </div>
            </div>
        )}
        {tilt.key === 'seg.tilt' && (
            <div className="flex items-center gap-3">
                <TiltMark side={tilt.side!}/>
                <div className="min-w-0">
                    <p className="m-0 text-callout font-semibold leading-snug">
                        {t(tilt.side === 'left' ? 'seg.leanLeft' : 'seg.leanRight')}
                        <span className="text-ink-2"> · {tilt.pct}%</span>
                    </p>
                    {drop && <p className="m-0 mt-1 text-subhead text-ink-2">
                        {format(t(uphill ? 'seg.dropUp' : 'seg.drop'), {side: edge(drop.side), m: drop.m, other: edge(drop.other)})}
                    </p>}
                </div>
            </div>
        )}
        {tilt.key === 'seg.level' && <p className="m-0 text-callout font-semibold">{t('seg.level')}</p>}
        {s.passes > 0 && <p data-testid="seg-passes" className="m-0 text-footnote text-ink-2">{format(t(countKey(s.passes, 'seg.passesOne', 'seg.passes')), {n: s.passes})}</p>}
        {winter !== null && <div className="flex flex-col gap-1">
            <p data-testid="seg-winter" className="m-0 text-footnote text-ink-2">{format(t('seg.lastWinter'), {winter: winterName(winter)})}</p>
            {isOld(winter, now) && <p className="m-0 text-footnote font-semibold text-warn">{t('seg.lastWinterOld')}</p>}
        </div>}
    </>;
}

/** Whether the list of ski days stays open: not for another section, but under the report window, and as long as one
 *  of its tracks is shown on the map. */
export const keepsOpen = (o: {sameSection: boolean; kept: boolean; showing: boolean}) => o.sameSection || o.kept || o.showing;

/** The ski days a segment is made of, in a row that opens. Each has its own Report button: a bad track is reported
 * whole, which takes it out of every segment it crosses. */
export function SegmentTracks({tracks: all, open, onOpen, onReport, showing = null, onShow, hidden = []}: {
    tracks: SegmentTrack[]; open: boolean; onOpen: (open: boolean) => void; onReport?: (track: string) => void;
    showing?: string | null; onShow?: (track: string | null) => void;
    hidden?: number[];
}) {
    const {lang, t} = useLang();
    // A day that was just taken off the map is no longer one of the days here.
    const tracks = all.filter(r => !fullyHidden(r.ids, hidden));
    if (tracks.length === 0) return null;
    const shown = tracks.slice(0, MAX_TRACKS);
    const label = (r: SegmentTrack) => formatDate(r.date, lang) ?? t('seg.trackUndated');
    // Rows that would read the same get a short id from their track name, so the owner can tell them apart.
    const same = (r: SegmentTrack) => tracks.filter(o => label(o) === label(r)).length > 1;
    return (
        <div data-testid="seg-tracks" className="flex flex-col gap-1">
            <ListGroup>
                <button type="button" aria-expanded={open} onClick={() => onOpen(!open)}
                        className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                    <span className="flex-1 min-w-0 break-words text-body font-semibold">{t('seg.daysHere')}</span>
                    <span className="shrink-0 text-body text-ink-2 tabular-nums">{tracks.length}</span>
                    <span className={`shrink-0 text-ink-3 flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
                </button>
                {open && shown.map(r => (
                    <div key={r.track} className="min-h-[44px] flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-1.5">
                        <span className="flex-1 min-w-[8rem]">
                            <span className="block text-body font-semibold truncate">{same(r) ? `${label(r)} · ${shortId(r.track)}` : label(r)}</span>
                            <span className="block text-footnote text-ink-2">{format(t(countKey(r.descents, 'seg.trackDescentsOne', 'seg.trackDescents')), {n: r.descents})}</span>
                        </span>
                        {onShow && <Button variant="secondary" aria-pressed={showing === r.track} onClick={() => onShow(showing === r.track ? null : r.track)}>
                            {t(showing === r.track ? 'seg.trackHide' : 'seg.trackShow')}
                        </Button>}
                        {onReport && <Button variant="secondary" onClick={() => onReport(r.track)}>{t('report.button')}</Button>}
                    </div>
                ))}
            </ListGroup>
            {open && tracks.length > MAX_TRACKS && <p className="m-0 px-4 text-footnote text-ink-2">{format(t('seg.trackMore'), {n: tracks.length - MAX_TRACKS})}</p>}
        </div>
    );
}

/** Numbers for one tapped segment of the slope surface. */
export default function SegmentSheet({statsUrl, id, onClose, tracksFor, onReport, onShowTrack, kept = false, hidden = [], lastWinterFor, onRouteHere, place, onBox, status, lines}: SegmentSheetProps) {
    const {t} = useLang();
    const [state, setState] = useState<State>({status: 'loading'});
    const [shown, setShown] = useState<ShowState>(NOTHING);
    const [daysOpen, setDaysOpen] = useState(false);
    // The id effect must read the current shown track without re-running when it changes.
    const shownRef = useRef(shown);
    shownRef.current = shown;
    const step = (e: ShowEvent) => {
        const next = showStep(shown, e);
        setShown(next);
        onShowTrack?.(next.ids);
    };
    // Another segment, or the card closed: nothing stays highlighted. Covered by the report sheet it stays.
    const lastId = useRef<string | null>(null);
    useEffect(() => {
        const covered = id === null && kept;
        const same = id !== null && id === lastId.current;
        let showing = shownRef.current.showing !== null;
        if (!covered) lastId.current = id;
        if (!covered && !same && showing) {
            const next = showStep(shownRef.current, {kind: 'reset'});
            setShown(next);
            onShowTrack?.(next.ids);
            showing = false;
        }
        if (!keepsOpen({sameSection: same, kept: covered, showing})) setDaysOpen(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id, kept]);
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
    const list = s && s.d && tracksFor ? tracksFor(s.d) : null;
    // The shown track was just reported (all its descents hidden): nothing is left to show.
    const shownGone = list !== null && shown.showing !== null
        && fullyHidden(list.find(r => r.track === shown.showing)?.ids ?? [], hidden);
    useEffect(() => {
        if (!shownGone) return;
        const next = showStep(shownRef.current, {kind: 'reset'});
        setShown(next);
        onShowTrack?.(next.ids);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shownGone]);
    // Closing the list by hand takes its shown track off the map: no track is left there without its Hide button.
    const openDays = (open: boolean) => {
        if (!open && shown.showing !== null) step({kind: 'reset'});
        setDaysOpen(open);
    };
    return (
        <BottomSheet open={id !== null} onClose={onClose} onBox={onBox} title={segmentTitle(s, t)} subtitle={segmentSubtitle(s, t)}
                     footer={cardFooter(s !== null, onRouteHere, place)}>
            <div className="flex flex-col gap-3" data-testid="segment-sheet">
                {state.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
                {state.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('sheet.error')}</p>}
                {s && status && lines && <StatusNote lines={lines} status={status.all} now={status.now} own={status.own}/>}
                {s && <SegmentBody s={s} winter={s.d && lastWinterFor ? lastWinterFor(s.d) : null}/>}
                {list && <SegmentTracks tracks={list} open={daysOpen} onOpen={openDays} onReport={onReport} showing={shown.showing} hidden={hidden}
                                        onShow={onShowTrack ? track => step({kind: 'toggle', track, tracks: list}) : undefined}/>}
            </div>
        </BottomSheet>
    );
}

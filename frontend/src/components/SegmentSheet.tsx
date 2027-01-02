import type {ReactNode} from 'react'
import {useEffect, useRef, useState} from 'react'
import type {SegmentTrack} from '../day/reportState'
import {countKey, format, type StringKey, useLang} from '../i18n'
import {RISE_COLOR} from '../legend'
import {formatDate} from '../map/descents'
import {isOld, winterName} from '../map/freshness'
import type {SheetBox} from '../map/keepInView'
import {runTitle} from '../map/runTitle'
import {compassKey, GRADE_COLORS, loadSegmentStats, roughKey, SegmentStats, showVerdict, tiltText, verdictKey, WAY_SHAPES,
    WAY_SIZE, type WayShape} from '../map/segments'
import {sectionPlace} from '../snow/snow'
import {Button} from '../ui/Button'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'
import {ListGroup} from '../ui/List'
import {StatTile, SWATCH_RING} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import {cardFooter, type RoutePlaceActions} from './RouteHereButton'
import {ageOf, stateOf} from '../status/status'
import {slopeLine} from '../status/words'
import {type CardStatus, StatusNote} from './ResortStatus'
import SnowTile from './SnowTile'
import {SteepScale} from './SteepScale'
import {TiltPicture} from './TiltPicture'
import {useBackClose} from './useBackClose'

interface SegmentSheetProps {
    /** When to leave from there for home. */
    home?: ReactNode;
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
    /** The tapped point, given only while the day server is on: what the snow is like there. */
    snow?: { at: [number, number] | null };
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void;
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

const MAX_TRACKS = 20
/** A short, stable tag from a track name ("day-3f9a2c..." gives "3f9a2c"). */
const shortId = (track: string) => track.replace(/^day-/, '').slice(0, 6)

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: SegmentStats };

const GRADE_NAME: Record<0 | 1 | 2, StringKey> = {0: 'resort.blue', 1: 'resort.red', 2: 'resort.black'};

/** The map's travel icon, turned to the compass word beside it (the nearest eighth of a turn). */
function WayIcon({shape, heading}: { shape: WayShape; heading: number }) {
    const turn = (Math.round(heading / 45) * 45) % 360;
    return (
        <svg data-testid={`way-${shape}`} viewBox={`0 0 ${WAY_SIZE} ${WAY_SIZE}`} width="18" height="18" className="shrink-0 fill-ink-2" aria-hidden="true" style={{transform: `rotate(${turn}deg)`}}>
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

/** The reported state of an open slope; a closed one has a row of its own, with a button (StatusNote). */
function OpenLine({lines, status}: {lines: string[]; status: CardStatus}) {
    const {t, lang} = useLang();
    const state = stateOf(lines, status.all, status.now);
    const line = state?.state === 'o' ? slopeLine(state, status.now, t, lang) : null;
    if (!line) return null;
    const today = ageOf(state!.at, status.now)?.age === 'today';
    return (
        <span data-testid="slope-status" className={`flex items-center gap-1.5 mb-0.5 font-semibold tabular-nums ${today ? 'text-ok' : ''}`}>
            <i aria-hidden="true" className="shrink-0 w-2 h-2 rounded-full bg-current"/>{line}
        </span>
    );
}

/** The line under the title: the section's place in its run, its length and the way it runs. A flat area has only a length. */
export function SegmentSubtitle({s, lines, status}: {s: SegmentStats; lines?: string[]; status?: CardStatus}) {
    const {t} = useLang();
    const hub = s.kind === 'hub', link = s.kind === 'link';
    const way: WayShape = link ? 'two' : s.up !== undefined ? 'chevron' : 'arrow';
    const parts = [!hub && s.k !== null && s.n !== null ? format(t('seg.of'), {k: s.k, n: s.n}) : null, `${Math.round(s.len)} m`].filter(Boolean).join(' · ');
    return <>
        {status && lines && <OpenLine lines={lines} status={status}/>}
        <span className="flex flex-wrap items-center gap-x-1.5">
            {hub || !Number.isFinite(s.heading) ? <span>{parts}</span> : <>
                <span>{parts} ·</span>
                <span data-testid="seg-direction" className="inline-flex items-center gap-0.5"><WayIcon shape={way} heading={s.heading}/>{t(link ? 'seg.bothWays' : compassKey(s.heading))}</span>
            </>}
        </span>
    </>;
}

/** The marked colour and how the steepness compares with it, or why the numbers are rough. Null when there is nothing to say. */
function marked(s: SegmentStats, verdict: boolean, t: (key: StringKey) => string): ReactNode {
    const rough = roughKey(s), why = rough && <p className="m-0 text-subhead font-semibold text-warn">{t(rough)}</p>;
    // Uphill and on flat ground a piste's colour means nothing.
    if (!verdict || s.up !== undefined || s.kind === 'hub') return why;
    if (s.signed === null) return why || (showVerdict(s) ? <p className="m-0 text-callout font-semibold">{t(verdictKey(s))}</p> : null);
    return (
        <div className="flex items-start gap-2.5">
            <i aria-hidden="true" className={`mt-0.5 shrink-0 w-5 h-5 rounded-full ${SWATCH_RING}`} style={{background: GRADE_COLORS[s.signed]}}/>
            <div className="min-w-0">
                <p className="m-0 text-callout leading-snug">{format(t('seg.marked'), {colour: t(GRADE_NAME[s.signed]).toLowerCase()})}</p>
                {why || (showVerdict(s) && <p className="m-0 text-callout font-semibold leading-snug">{format(t(verdictKey(s)), {n: s.steps})}</p>)}
            </div>
        </div>
    );
}

/** The numbers of one segment, below the title. `verdict`: also its marked colour and how its steepness compares with it. */
export function SegmentBody({s, verdict = true}: { s: SegmentStats; verdict?: boolean }) {
    const {t} = useLang();
    const tilt = tiltText(s);
    // An uphill stretch has no steepness to show and no grade to judge.
    const uphill = s.up !== undefined;
    // A link is skied both ways: its steepness has no sign.
    const unsigned = (v: number | null) => s.kind === 'link' && v !== null ? Math.abs(v) : v;
    const says = marked(s, verdict, t);
    return <>
        {uphill ? <>
            <div className="grid gap-2.5 grid-cols-2">
                <StatTile label={t('seg.length')} value={`${Math.round(s.len)} m`}/>
                <StatTile label={t('seg.climb')} value={`${s.up} m`} swatch={RISE_COLOR}/>
            </div>
            {says}
        </> : <section className="bg-surface-2 rounded-tile px-4 pt-3.5 pb-3 flex flex-col gap-2.5">
            <SteepScale avg={unsigned(s.avg)} max={s.kind === 'hub' ? null : unsigned(s.max)} rough={s.rough}/>
            {says && <div className="pt-2.5 border-t border-separator">{says}</div>}
        </section>}
        {tilt.key && <section className="bg-surface-2 rounded-tile px-3 py-1.5 min-h-[64px] flex items-center gap-3">
            <TiltPicture side={tilt.side} pct={tilt.pct}/>
            <p className="m-0 flex-1 min-w-0 text-callout font-semibold leading-snug">{t(tilt.key === 'seg.level' ? 'seg.level' : tilt.side === 'left' ? 'seg.leanLeft' : 'seg.leanRight')}</p>
            {tilt.pct !== undefined && <span className="shrink-0 pr-1 text-metric-sm font-bold tabular-nums">{tilt.pct}%</span>}
        </section>}
    </>;
}

/** How many runs it is made of, and when the last was: the small lines under the ski days. */
export function Recorded({s, winter = null, now = new Date()}: {s: SegmentStats; winter?: number | null; now?: Date}) {
    const {t} = useLang();
    if (s.passes <= 0) return null;
    const runs = format(t(countKey(s.passes, 'seg.runsOne', 'seg.runs')), {n: s.passes});
    return (
        <span className="block text-footnote font-normal text-ink-2" data-testid="seg-runs">
            {winter === null ? runs : format(t('seg.runsLast'), {runs, winter: winterName(winter)})}
            {winter !== null && isOld(winter, now) && <span className="block font-semibold text-warn">{t('seg.lastWinterOld')}</span>}
        </span>
    );
}

/** Whether the list of ski days stays open: not for another section, but under the report window, and as long as one
 *  of its tracks is shown on the map. */
export const keepsOpen = (o: {sameSection: boolean; kept: boolean; showing: boolean}) => o.sameSection || o.kept || o.showing;

/** The ski days a segment is made of, in a row that opens; `about` stands under their number, and alone without them. Each has its own Report button: a bad track is reported
 * whole, which takes it out of every segment it crosses. */
export function SegmentTracks({tracks: all, about, open, onOpen, onReport, showing = null, onShow, hidden = []}: {
    tracks: SegmentTrack[]; about?: ReactNode; open: boolean; onOpen: (open: boolean) => void; onReport?: (track: string) => void;
    showing?: string | null; onShow?: (track: string | null) => void;
    hidden?: number[];
}) {
    const {lang, t} = useLang();
    // A day that was just taken off the map is no longer one of the days here.
    const tracks = all.filter(r => !fullyHidden(r.ids, hidden));
    if (tracks.length === 0) return about ? <div className="px-4">{about}</div> : null;
    const shown = tracks.slice(0, MAX_TRACKS);
    const label = (r: SegmentTrack) => formatDate(r.date, lang) ?? t('seg.trackUndated');
    // Rows that would read the same get a short id from their track name, so the owner can tell them apart.
    const same = (r: SegmentTrack) => tracks.filter(o => label(o) === label(r)).length > 1;
    return (
        <div data-testid="seg-tracks" className="flex flex-col gap-1">
            <ListGroup>
                <button type="button" aria-expanded={open} onClick={() => onOpen(!open)}
                        className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                    <span className="flex-1 min-w-0 break-words text-callout font-semibold">{format(t(countKey(tracks.length, 'seg.daysOne', 'seg.days')), {n: tracks.length})}{about && <>{' '}{about}</>}</span>
                    <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
                </button>
                <Fold open={open} className="divide-y divide-separator">{shown.map(r => (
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
                ))}</Fold>
            </ListGroup>
            <Fold open={open && tracks.length > MAX_TRACKS}><p className="m-0 px-4 text-footnote text-ink-2">{format(t('seg.trackMore'), {n: tracks.length - MAX_TRACKS})}</p></Fold>
        </div>
    );
}

/** Numbers for one tapped segment of the slope surface. */
export default function SegmentSheet({home, statsUrl, id, onClose, tracksFor, onReport, onShowTrack, kept = false, hidden = [], lastWinterFor, onRouteHere, place, onBox, status, lines, snow, onOwnWeather}: SegmentSheetProps) {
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
        <BottomSheet open={id !== null} onClose={onClose} onBox={onBox} title={segmentTitle(s, t)} subtitle={s ? <SegmentSubtitle s={s} lines={lines} status={status}/> : undefined}
                     footer={cardFooter(s !== null, onRouteHere, place)}>
            <div className="flex flex-col gap-2.5" data-testid="segment-sheet">
                {state.status === 'loading' && <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>}
                {state.status === 'error' && <p role="alert" className="m-0 text-subhead text-danger">{t('sheet.error')}</p>}
                {home}
                {s && status && lines && stateOf(lines, status.all, status.now)?.state !== 'o' && <StatusNote lines={lines} status={status.all} now={status.now} own={status.own}/>}
                {s && <SegmentBody s={s}/>}
                {s && snow && id && <SnowTile key={id} row place={sectionPlace(id, s, lines, snow.at)} onOwnWeather={onOwnWeather}/>}
                {s && <SegmentTracks tracks={list ?? []} about={s.passes > 0 && <Recorded s={s} winter={s.d && lastWinterFor ? lastWinterFor(s.d) : null}/>}
                                     open={daysOpen} onOpen={openDays} onReport={onReport} showing={shown.showing} hidden={hidden}
                                     onShow={onShowTrack && list ? track => step({kind: 'toggle', track, tracks: list}) : undefined}/>}
            </div>
        </BottomSheet>
    );
}

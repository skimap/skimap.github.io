import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref} from 'react'
import type maplibregl from 'maplibre-gl'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import {padTop, safeAreaTop} from '../ui/safeArea'
import {clearOf, covered as coveredEdges} from '../ui/freeMap'
import {radioKeys, radioTab} from '../ui/radioKeys'
import {tileUrl, type Manifest} from '../map/manifest'
import {fitOptions} from '../map/bearing'
import {locate} from '../map/position'
import {gradeOf, setAvoided as drawAvoided, setPins, setRoute, stepColor, type Pin} from '../map/routeLayer'
import {markPlace, showWayMarks} from '../map/wayMarks'
import {useFarOut} from '../map/useFarOut'
import type {RouteOk} from '../route/follow'
import {useRouteGraph} from '../route/useRouteGraph'
import {reportedIn, reportedOn, type Reported} from '../route/reported'
import {type Status, useClosedAround} from '../status/useStatus'
import type {Pace} from '../day/pace'
import {useRouteSun} from '../route/useRouteSun'
import {sunOn} from '../sun/routeSun'
import {useWays, type RouteSun, type Trouble, type WaysFor} from '../route/useWays'
import {addAvoided, addStop, dropDone, removeStop, reverseStops, setPause, swapStops, usePlaces, type Places} from '../route/usePlaces'
import {avoidedName, closedEdges, closedLines, groomed, moving, type Avoided, type AvoidKind} from '../route/ways'
import {liftFoot, type AimedLift} from '../route/liftFoot'
import {liftsCloseFlag, nearestName, tooSteep, type LatLon, type Mode, type PassedStop, type RouteResult, type Step} from '../route/graph'
import type {Departure} from '../route/plan'
import type {SharedLink} from '../route/share'
import {Button, IconButton} from '../ui/Button'
import {SwitchRow} from '../ui/SwitchRow'
import {Marked} from '../ui/Marked'
import {fieldClass} from '../ui/field'
import {Rolling} from '../ui/Rolling'
import {useMark} from '../ui/useMark'
import {BackIcon, LocateIcon, SwapIcon} from '../ui/icons'
import SidePanel from '../ui/SidePanel'
import BottomSheet from './BottomSheet'
import MapCross, {placeUnder} from './MapCross'
import {useOffline} from './OfflineChip'
import PlacePicker from './PlacePicker'
import ReportedClosed, {type RouteReports} from './ReportedClosed'
import RouteStops, {AddMore, StopButtons, StopMark, stopTimes, type AvoidRow, type StopRow} from './RouteStops'
import WayBoxes, {howLong, sunPercent, type WayInfo} from './WayBoxes'
import {HUT_LABEL, hutAt} from '../map/huts'
import {useHutList} from '../map/useHuts'
import type {SheetBox} from '../map/keepInView'
import {useBackClose} from './useBackClose'
import {POINTS, usePiece} from './usePiece'

const CLOSE_KEY = 'skimap-lifts-close'
const DEFAULT_CLOSE = '16:00'
const SUNNY_KEY = 'skimap.sunny'
const MODES: {mode: Mode; key: StringKey}[] = [
    {mode: 'fastest', key: 'route.fastest'}, {mode: 'blue', key: 'route.blue'}, {mode: 'red', key: 'route.red'},
]

export type {RouteSun} from '../route/useWays'

/** The point that the next tap on the map sets: an end of the way, one more stop, or one more place to avoid. */
export type Which = 'from' | 'to' | 'stop' | 'avoid';
/** "My location" (at: its position once known) or a point tapped on the map (at: null until tapped). */
export interface FromPoint { kind: 'location' | 'map'; at: LatLon | null }

/** What From becomes when a position request ends (null: it failed). A start the person tapped meanwhile stays,
 * and so does an earlier fix when only the refresh failed. */
export function afterLocate(from: FromPoint, at: LatLon | null): FromPoint {
    if (from.kind !== 'location') return from;
    if (!at && from.at) return from; // a failed refresh keeps the earlier fix
    return at ? {kind: 'location', at} : {kind: 'map', at: null};
}

/** What a step is called: its name, else what kind of step it is. */
export function stepName(s: Step, t: (k: StringKey) => string): string {
    const lift = s.name ?? t('route.lift');
    return s.kind === 'lift' ? (s.down ? format(t('route.down'), {x: lift}) : lift)
        : s.kind === 'walk' ? t('route.walk')
        : s.name !== null && /^\d+ ?[a-z]?$/i.test(s.name) ? format(t('route.run'), {x: s.name}) // "2" alone says nothing
        : s.name ?? (s.runGrade === 0 || s.runGrade === 1 || s.runGrade === 2 ? t(`route.unnamed${s.runGrade}`) : t('route.ski'));
}

/** ", 48% over 100 m" for a slope with a part of a harder colour than its grade, else nothing. */
const harderPart = (s: Step, t: (k: StringKey) => string) => s.steep === undefined || s.grade === null || gradeOf(s.steep) <= gradeOf(s.grade) ? ''
    : `, ${format(t('route.over100'), {n: `${s.est ? '≈' : ''}${s.steep}`})}`;

/** The step with the steepest of the parts over the limit of `mode`. */
const steepestPart = (steps: Step[], mode: Mode): Step | undefined => steps.filter(s => tooSteep(s, mode)).sort((a, b) => b.steep! - a.steep!)[0];
const steepText = (key: 'route.steepPart' | 'route.small.steep', s: Step, t: (k: StringKey) => string) =>
    format(t(key), {x: stepName(s, t), n: `${s.est ? '≈' : ''}${s.steep}`});

const reportedName = (r: Reported, t: (k: StringKey) => string) =>
    stepName({kind: r.lift ? 'lift' : 'ski', name: r.name, runGrade: r.grade} as Step, t);

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
/** The start and the minutes as they are shown, added up: "09:00" and "11 min" never arrive at "09:10". */
const arrival = (depart: Date, seconds: number) => hhmm(new Date(Math.floor(depart.getTime() / 60000) * 60000 + minutes(seconds) * 60000));

/** When one comes to a stop, and when one goes on after a break there. */
const timesAt = (depart: Date, s: PassedStop) => ({time: arrival(depart, s.at), leaves: s.pause ? arrival(depart, s.at + s.pause) : null});

function readClose(): string {
    try {
        const v = localStorage.getItem(CLOSE_KEY);
        return v && /^\d{2}:\d{2}$/.test(v) ? v : DEFAULT_CLOSE;
    } catch { return DEFAULT_CLOSE; }
}

/** The lifts have stopped, by the closing time set in the route window. */
export function liftsStopped(now: Date, close = readClose()): boolean {
    return hhmm(now) >= close;
}

function readSunny(): boolean {
    try { return localStorage.getItem(SUNNY_KEY) === '1'; } catch { return false; }
}

/** What to draw on the map: the computed route, but while following a re-route with no way keeps the last good one. */
/** Which route the map was last fitted to. Returns the new key when the map should be fitted to this route
 *  (a new start, destination, mode or lift choice), or null when it already was: reopening the sheet keeps
 *  the view the person left. Points are compared to about 10 m, so GPS jitter on "from me" does not refit. */
export function routeFit(last: string | null, r: WaysFor): string | null {
    const p = (a: LatLon) => `${a[0].toFixed(4)},${a[1].toFixed(4)}`;
    const key = `${p(r.from)}|${p(r.to)}|${r.mode}|${r.noLifts ? 1 : 0}${r.sunnier ? '|sun' : ''}${r.via ? `|${r.via}` : ''}${r.shut ? `|${r.shut}` : ''}`;
    return key === last ? null : key;
}

/** Ask for a position when the sheet shows from My location, unless a route is already kept (reopened from the
 *  bar, or uncovered): that route stays as the bar summarised it. */
export function shouldAskLocation(o: {visible: boolean; fromKind: 'location' | 'map'; following: boolean; kept: boolean}): boolean {
    return o.visible && o.fromKind === 'location' && !o.following && !o.kept;
}

/** "18 min · 2 lifts · arrive 14:22", for the sheet and the minimised bar. */
export function routeSummary(r: RouteOk, depart: Date, t: (k: StringKey) => string): string {
    return format(t(r.lifts === 0 ? 'route.summaryNone' : r.lifts === 1 ? 'route.summaryOne' : 'route.summary'), {
        min: howLong(r.total, t), lifts: r.lifts, time: arrival(depart, r.total),
    });
}

/** "18 min · 2 lifts", for the minimised bar: no arrival time, which would be stale by the time it is read. */
export function routeBarSummary(r: RouteOk, t: (k: StringKey) => string): string {
    return format(t(r.lifts === 0 ? 'route.bar.summaryNone' : r.lifts === 1 ? 'route.bar.summaryOne' : 'route.bar.summary'), {min: howLong(r.total, t), lifts: r.lifts});
}

/** A kept route that becomes visible again leaves from now: its clock is refreshed, its start point is not. */
export function shouldRefreshDepart(o: {visible: boolean; wasVisible: boolean; kept: boolean}): boolean {
    return o.visible && !o.wasVisible && o.kept;
}

/** A point, to look up the name it was chosen by. */
export const placeKey = ([lat, lon]: LatLon): string => `${lat},${lon}`;

/** What the way goes between: another one when a new start or destination is chosen, not when the person moves or changes an
 *  option. The phone's sheet shrinks for each. */
export const planKey = (fromKind: FromPoint['kind'], r: {from: LatLon; to: LatLon; via?: string}): string =>
    `${fromKind === 'location' ? 'me' : placeKey(r.from)}|${placeKey(r.to)}${r.via ? `|${r.via}` : ''}`;

/** "45 min of it break", under the whole time. */
const breakText = (seconds: number, t: (k: StringKey) => string) => format(t('route.breakOf'), {time: howLong(seconds, t)});

/** The small sheet's second line: the breaks, and what makes the arrival above it no plain "now plus so many minutes". */
export function smallNote(p: {departs?: Departure['why']; depart: Date; closed: number[]; steep?: string; shut?: boolean; out?: string; pause?: number}, now: Date, t: (k: StringKey) => string): string | null {
    if (p.pause) return [breakText(p.pause, t), smallNote({...p, pause: 0}, now, t)].filter(Boolean).join(' · ');
    if (p.shut) return t('route.small.shut');
    if (p.departs === 'stopped' || p.departs === 'chosen') return leavesText(p.depart, now, t);
    return p.closed.length > 0 ? t('route.small.closed') : p.steep ?? (p.out ? format(t('route.small.out'), {x: p.out}) : null);
}

const leavesText = (depart: Date, now: Date, t: (k: StringKey) => string) =>
    format(t(sameDay(depart, now) ? 'route.leaveToday' : 'route.leaveTomorrow'), {time: hhmm(depart)});

export function routeToDraw(open: boolean, computed: {result: RouteResult} | null, following: boolean, lastOk: RouteResult | null): RouteResult | null {
    if (!open || !computed) return null;
    return following && !computed.result.ok && lastOk ? lastOk : computed.result;
}

export interface RouteBodyProps {
    lang: Lang;
    from: FromPoint;
    to: LatLon | null;
    mode: Mode;
    /** Leave lifts out; the grade limit of `mode` still holds. */
    noLifts: boolean;
    /** Prefer sunny slopes. */
    sunny?: boolean;
    /** Absent on a map without sun data: the switch is then not shown. */
    onSunny?: (v: boolean) => void;
    /** What the sun does on the way (with the switch on). */
    sun?: RouteSun | null;
    /** Lifts-close time, "HH:MM". */
    close: string;
    /** The chosen start time, "HH:MM"; null: now. */
    leave?: string | null;
    onLeave?: (time: string | null) => void;
    /** Why the way starts when it does. */
    departs?: Departure['why'];
    /** The point being chosen: the fields then offer a search by name. */
    picker?: ReactNode;
    result: RouteResult | null;
    /** The person's own speed is in the times. */
    pace?: Pace | null;
    /** When the route was computed: board times and arrival count from here. */
    depart: Date;
    /** Indices of steps whose lift is boarded after closing. */
    closed: number[];
    /** false: fine; 'hint': no position yet (a quiet hint); 'failed': the locate button found none (an alert). */
    noLocation: false | 'hint' | 'failed';
    /** The map is zoomed out so far that no slope can be tapped. */
    farOut?: boolean;
    /** What a point on the map is called (a run or lift nearby, else a generic label). */
    nameOf: (at: LatLon) => string;
    loadFailed: boolean;
    loading: boolean;
    onPick: (which: Which) => void;
    onLocation: () => void;
    onMode: (m: Mode) => void;
    onNoLifts: (v: boolean) => void;
    onClose: (time: string) => void;
    onShareRoute?: () => void;
    onShareArrival?: () => void;
    /** Send the destination to the group as the meeting point. */
    onSendToGroup?: () => void;
    /** The ways to choose from, and which one is chosen (`result` is that one). */
    ways?: WayInfo[];
    way?: number;
    onWay?: (i: number) => void;
    /** The stops, and the places to avoid. */
    stops?: StopRow[];
    avoided?: AvoidRow[];
    onSwapStops?: (i: number) => void;
    onPause?: (i: number, minutes: number) => void;
    onRemoveStop?: (i: number) => void;
    onRemoveAvoided?: (i: number) => void;
    /** Opens the list (absent on a laptop, where it is always there). */
    onPlaces?: () => void;
    /** Why there is no way, when a stop or the avoided places are the reason; `onTrouble` removes those. */
    trouble?: Trouble | null;
    onTrouble?: () => void;
    /** What today's reports call closed; `onUseStatus` switches them off for today (absent where nothing is reported). */
    reports?: RouteReports;
    useStatus?: boolean;
    onUseStatus?: (v: boolean) => void;
}

const SELECT = `${fieldClass} flex-1 min-w-0 py-1 text-left leading-tight active:opacity-70`;
const FIELD_TEXT = 'line-clamp-2 [overflow-wrap:anywhere]';
const LABEL = 'block text-footnote font-semibold uppercase text-ink-2';

type PointsProps = Pick<RouteBodyProps, 'lang' | 'from' | 'to' | 'noLocation' | 'farOut' | 'nameOf' | 'onPick' | 'onLocation' | 'picker'> & {
    /** The phone card: the labels sit beside the fields, not above them. */
    compact?: boolean;
    /** Swap From and To (absent: the button is off, e.g. while following). */
    onSwap?: () => void;
};
type ModesProps = Pick<RouteBodyProps, 'lang' | 'mode' | 'onMode'>;
type StepsProps = Pick<RouteBodyProps, 'reports' | 'ways' | 'way' | 'onWay' | 'stops' | 'trouble' | 'onTrouble' | 'pace' | 'sun' | 'sunny' | 'lang' | 'mode' | 'noLifts' | 'result' | 'depart' | 'departs' | 'closed' | 'loadFailed' | 'loading' | 'onShareRoute' | 'onShareArrival' | 'onSendToGroup'>
    & {onWithoutLifts?: () => void; onShowFastest?: () => void};

/** From and To with the swap button, and the hints about a missing position. */
export function RoutePoints(p: PointsProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const point = (at: LatLon | null) => at ? p.nameOf(at) : t('route.tapMap');
    const fromText = p.from.kind === 'location' ? t('route.myLocation') : point(p.from.at);
    return (
        <>
            <div className={`flex flex-col ${p.compact ? 'gap-1' : 'gap-3'}`}>
                <div className={`flex ${p.compact ? '' : 'flex-wrap '}items-center gap-x-2 gap-y-1`}>
                    <span className={LABEL + (p.compact ? ' w-16 min-w-fit shrink-0' : ' basis-full')}>{t('route.from')}</span>
                    <button type="button" className={SELECT} aria-label={`${t('route.from')}: ${fromText}`} onClick={() => p.onPick('from')}><span className={FIELD_TEXT}>{fromText}</span></button>
                    <IconButton label={t('route.myLocation')} pressed={p.from.kind === 'location'} onClick={p.onLocation}>
                        <LocateIcon size={20}/>
                    </IconButton>
                </div>
                <div className={`flex ${p.compact ? '' : 'flex-wrap '}items-center gap-x-2 gap-y-1`}>
                    <span className={LABEL + (p.compact ? ' w-16 min-w-fit shrink-0' : ' basis-full')}>{t('route.to')}</span>
                    <button type="button" className={SELECT} aria-label={`${t('route.to')}: ${point(p.to)}`} onClick={() => p.onPick('to')}><span className={FIELD_TEXT}>{point(p.to)}</span></button>
                    <IconButton label={t('route.swap')} onClick={p.onSwap} disabled={!p.onSwap || !canSwap(p.from, p.to)}>
                        <SwapIcon size={20}/>
                    </IconButton>
                </div>
            </div>
            {p.picker}
            {/* a phone's sheet says it in its one line */}
            {(p.farOut || p.noLocation === 'hint') && !p.picker && !p.compact && <p className="m-0 mt-2 text-subhead text-ink-2">{p.farOut ? `${t('route.farOut')}. ${t('route.farOutHow')}` : t('route.locationHint')}</p>}
            {p.noLocation === 'failed' && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t('route.noLocation')}</p>}
        </>
    );
}

const CHIP = 'min-h-[44px] px-2.5 min-[360px]:px-3.5 rounded-full whitespace-nowrap shrink-0 text-callout font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** Fastest, Up to blue and Up to red: pick one. They wrap when they do not fit. */
export function RouteModes(p: ModesProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const group = useRef<HTMLDivElement>(null);
    useMark(group, p.mode);
    return (
        <div ref={group} data-testid="route-chips" role="radiogroup" aria-label={t('route.title')} onKeyDown={radioKeys} className="relative isolate flex flex-wrap items-center gap-1.5 min-[360px]:gap-2">
            {MODES.map(({mode, key}, i) => (
                <button key={mode} type="button" role="radio" aria-checked={p.mode === mode} tabIndex={radioTab(p.mode === mode, i === 0, true)} onClick={() => p.onMode(mode)}
                        className={`${CHIP} press-in relative ${p.mode === mode ? 'text-on-accent' : 'text-ink'}`}>
                    <Marked on={p.mode === mode}/><span className="block">{t(key)}</span>
                </button>
            ))}
        </div>
    );
}

/** Avoid lifts and sunny slopes, each in a row of its own so that neither is hidden at the end of the chips. */
function RouteSwitches(p: Pick<RouteBodyProps, 'lang' | 'sunny' | 'onSunny' | 'noLifts' | 'onNoLifts' | 'useStatus' | 'onUseStatus'>) {
    return (
        <>
            <SwitchRow label={STRINGS[p.lang]['route.nolifts']} checked={p.noLifts} onChange={p.onNoLifts}/>
            {p.onSunny && <SwitchRow label={STRINGS[p.lang]['route.sunny']} checked={!!p.sunny} onChange={p.onSunny}/>}
            {p.onUseStatus && <SwitchRow label={STRINGS[p.lang]['route.useStatus']} detail={p.useStatus ? undefined : STRINGS[p.lang]['route.useStatusOff']} checked={!!p.useStatus} onChange={p.onUseStatus}/>}
        </>
    );
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** What the sun does on the way, in one sentence. The share is an estimate, so it is rounded to 5 %. */
export function sunText(sun: RouteSun, depart: Date, t: (k: StringKey) => string): string {
    if (sun === 'loading') return '…';
    if (sun === 'none') return t('route.sun.none');
    if (sun === 'failed') return t('route.sun.failed');
    if (sun.kind === 'unknown') return t('route.sun.unknown');
    if (sun.kind === 'cloud') return t('route.sun.cloud');
    const about = (share: number) => `≈${sunPercent(share)}`;
    const n = about(sun.share);
    const said = sun.kind === 'same' ? format(t('route.sun.same'), {n})
        : sun.extra < 30 ? format(t('route.sun.sunnierFree'), {n, p: about(sun.plain)})
        : format(t('route.sun.sunnier'), {n, p: about(sun.plain), m: minutes(sun.extra)});
    const when = sun.day ? `${format(t(sameDay(sun.day, depart) ? 'route.sun.today' : 'route.sun.tomorrow'), {time: hhmm(sun.day)})} ` : '';
    return `${when}${said} · ${t(sun.forecast ? 'route.sun.estimate' : 'route.sun.noForecast')}`;
}

/** When to start, and when the lifts close. */
function RouteTimes(p: Pick<RouteBodyProps, 'lang' | 'close' | 'onClose' | 'leave' | 'onLeave' | 'depart'>) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <>
        {p.onLeave && (
            <div className="flex items-center gap-3 mt-1 min-h-[44px] text-body">
                <label className="flex-1 min-w-0 flex items-center justify-between gap-3">
                    <span className="min-w-0">{t('route.leave')}</span>
                    <input type="time" value={p.leave ?? hhmm(p.depart)} onChange={e => e.target.value && p.onLeave?.(e.target.value)}
                           className={`${fieldClass} !w-auto shrink-0`}/>
                </label>
                {p.leave && <Button variant="plain" small className="shrink-0" onClick={() => p.onLeave?.(null)}>{t('route.leaveNow')}</Button>}
            </div>
        )}
        <label className="flex items-center justify-between gap-3 mt-1 min-h-[44px] text-body">
            <span className="min-w-0">{t('route.close')}</span>
            <input type="time" value={p.close} onChange={e => e.target.value && p.onClose(e.target.value)}
                   className={`${fieldClass} !w-auto shrink-0`}/>
        </label>
        </>
    );
}

/** How long the way takes and when it arrives, or why there is no route. */
function RouteAnswer(p: StepsProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const offline = useOffline();
    const r = p.result;
    const steep = r?.ok ? steepestPart(r.steps, p.mode) : undefined;
    const noRoute = p.mode === 'blue' ? 'route.noneBlue' : p.mode === 'red' ? 'route.noneRed' : 'route.none';
    const failure = r && !r.ok ? ({
        'start-off-network': 'route.startOff', 'end-off-network': 'route.endOff', 'no-route': noRoute,
    } as const)[r.reason] : null;
    return (
        <>
            {p.loading && !r && <p className="m-0 mt-3 text-subhead text-ink-2" role="status">…</p>}
            {p.loadFailed && <p role="alert" className="m-0 mt-3 text-subhead text-danger">{t(offline ? 'route.notSaved' : 'route.loadFailed')}</p>}
            {failure && p.trouble && (
                <div className="mt-3 flex flex-col gap-2">
                    <p role="alert" className="m-0 text-body">{p.trouble.kind === 'avoided' ? t('route.noneAvoid')
                        : format(t(p.trouble.off ? 'route.stopOff' : 'route.noneStop'), {x: format(t('route.stopNth'), {n: p.trouble.stop + 1})})}</p>
                    <Button variant="secondary" onClick={p.onTrouble}>{t(p.trouble.kind === 'avoided' ? 'route.clearAvoid' : 'route.removeStop')}</Button>
                    {p.trouble.kind === 'stop' && !p.trouble.off && p.mode !== 'fastest' && <Button variant="secondary" onClick={p.onShowFastest}>{t('route.showFastest')}</Button>}
                </div>
            )}
            {failure && !p.trouble && (
                <div className="mt-3 flex flex-col gap-2">
                    <p role="alert" className="m-0 text-body">{t(failure)}</p>
                    {failure === noRoute && p.mode !== 'fastest' && (
                        <Button variant="secondary" onClick={p.onShowFastest}>{t('route.showFastest')}</Button>
                    )}
                </div>
            )}
            {r && r.ok && (
                <div className="mt-3">
                    {!!p.ways?.length && <div data-shared className="mb-3"><WayBoxes lang={p.lang} ways={p.ways} chosen={p.way ?? 0} onChoose={i => p.onWay?.(i)}/></div>}
                    {(p.departs === 'stopped' || p.departs === 'chosen') && (
                        <p data-testid="route-leaves" className="m-0 text-subhead text-ink-2">
                            {p.departs === 'stopped' && `${t('route.stopped')} `}
                            {leavesText(p.depart, new Date(), t)}:
                        </p>
                    )}
                    <p className="m-0 text-headline font-bold">
                        <Rolling text={routeSummary(r, p.depart, t)}/>
                    </p>
                    {!!r.pause && <p data-testid="route-break" className="m-0 text-subhead text-ink-2">{breakText(r.pause, t)}</p>}
                    {p.pace && r.steps.some(s => s.kind === 'ski') && (
                        <p data-testid="route-pace" className="m-0 text-subhead text-ink-2">{t(Math.abs(p.pace.today - 1) < 0.05 ? 'route.ownPace' : 'route.ownPaceToday')}</p>
                    )}
                    {p.sunny && p.sun && !(p.way && typeof p.sun === 'object') && <p data-testid="route-sun" className="m-0 text-subhead text-ink-2">{sunText(p.sun, p.depart, t)}</p>}
                    {r.steepest !== null && (
                        <p className="m-0 text-subhead text-ink-2">
                            {format(t('route.steepest'), {n: `${r.steepestEst ? '≈' : ''}${Math.round(r.steepest)}`})}
                        </p>
                    )}
                    {steep && (
                        <p data-testid="route-steep" className="m-0 mt-1 text-subhead font-semibold">
                            {steepText('route.steepPart', steep, t)}
                        </p>
                    )}
                    {p.reports && <ReportedClosed lang={p.lang} reports={p.reports} nameOf={x => reportedName(x, t)}/>}
                </div>
            )}
        </>
    );
}

/** The steps (Walk / Lift / Ski) and the share actions. */
function RouteList(p: StepsProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const r = p.result;
    if (!r || !r.ok) return null;
    const stepLabel = (s: Step) => stepName(s, t);
    // Stops already behind (while following) are in the list of places, not in this way.
    const behind = (p.stops ?? []).filter(s => s.done).length;
    const stopsAt = (step: number) => (r.stops ?? []).flatMap((s, i) => s.step === step ? [(
        <li key={`stop${i}`} data-testid="route-stop" className="flex items-center gap-3 min-h-[44px] py-1 -ml-[11px] text-body">
            <StopMark n={behind + i + 1}/>
            <span className="flex-1 min-w-0">
                <span className="block font-semibold line-clamp-2 [overflow-wrap:anywhere]">{p.stops?.[behind + i]?.name ?? format(t('route.stopNth'), {n: behind + i + 1})}</span>
                {!!s.pause && <span className="block text-subhead text-ink-2">{format(t('route.breakN'), {n: s.pause / 60})}</span>}
            </span>
            <span className="tabular-nums shrink-0">{stopTimes(timesAt(p.depart, s))}</span>
        </li>
    )] : []);
    return (
        <div>
            <ol className={`list-none m-0 mt-2 p-0 flex flex-col gap-1 ${r.stops?.length ? 'pl-[11px]' : ''}`}>
                {r.steps.flatMap((s, i) => {
                    const board = s.kind === 'lift'
                        ? format(t('route.board'), {time: hhmm(new Date(p.depart.getTime() + s.startOffset * 1000))}) : null;
                    const flagged = p.closed.includes(i);
                    return [...stopsAt(i),
                        <li key={i} className="flex items-center gap-3 min-h-[44px] text-body">
                            <span aria-hidden="true" className="w-1.5 self-stretch rounded-[2px] shrink-0"
                                  style={{background: stepColor(s)}}/>
                            <span className="flex-1 min-w-0">
                                <span className="block break-words line-clamp-2" title={stepLabel(s)}>{stepLabel(s)}</span>
                                {(board || (s.kind === 'ski' && s.grade !== null)) && (
                                    <span className="block text-subhead text-ink-2">
                                        {board}
                                        {s.kind === 'ski' && s.grade !== null && `${s.est ? '≈' : ''}${Math.round(s.grade)}%${harderPart(s, t)}`}
                                        {flagged && <b className="ml-2 text-danger">{t('route.closed')}</b>}
                                    </span>
                                )}
                            </span>
                            <span className="tabular-nums shrink-0">{format(t('route.minutes'), {n: minutes(s.time)})}</span>
                        </li>,
                    ];
                })}
                {stopsAt(r.steps.length)}
            </ol>
            {r.steps.some(s => s.est) && <p className="m-0 mt-2 text-subhead text-ink-2">{t('route.estimated')}</p>}
            {(p.closed.length > 0 || p.departs === 'stopped') && !p.noLifts && (
                <Button variant="secondary" full className="mt-2" onClick={p.onWithoutLifts}>{t('route.withoutLifts')}</Button>
            )}
            {(p.onShareRoute || p.onShareArrival || p.onSendToGroup) && (
                <div className="flex flex-col gap-2 mt-3">
                    {p.onShareRoute && <Button variant="secondary" full onClick={p.onShareRoute}>{t('route.share')}</Button>}
                    {p.onShareArrival && <Button variant="secondary" full onClick={p.onShareArrival}>{t('route.shareArrival')}</Button>}
                    {p.onSendToGroup && <Button variant="secondary" full onClick={p.onSendToGroup}>{t('meet.send')}</Button>}
                </div>
            )}
        </div>
    );
}

/** The answer, then the steps. `children` go between them. */
export function RouteSteps({children, ...p}: StepsProps & {children?: ReactNode}) {
    return <><RouteAnswer {...p}/>{children}<RouteList {...p}/></>;
}

/** Everything the route window holds, below its title: the whole body of the laptop panel. */
export function RouteBody(p: RouteBodyProps & {onWithoutLifts?: () => void; onShowFastest?: () => void; onSwap?: () => void}) {
    return (
        <>
            <div className="mt-3"><RoutePoints {...p}/></div>
            {p.stops && p.avoided && !p.picker && (
                <div className="mt-3">
                    <PlacesList {...p} stops={p.stops} avoided={p.avoided}/>
                    <PlaceButtons {...p}/>
                </div>
            )}
            <div className="mt-4"><RouteModes {...p}/></div>
            {/* the answer first: under the switches and a list of stops it would be below the edge of a laptop's window */}
            <RouteSteps {...p}>
                <RouteSwitches {...p}/>
                <RouteTimes {...p}/>
            </RouteSteps>
        </>
    );
}

const PlacesList = (p: Pick<RouteBodyProps, 'lang' | 'onSwapStops' | 'onPause' | 'onRemoveStop' | 'onRemoveAvoided'> & {stops: StopRow[]; avoided: AvoidRow[]}) => (
    <RouteStops lang={p.lang} stops={p.stops} avoided={p.avoided} onSwap={i => p.onSwapStops?.(i)} onPause={(i, m) => p.onPause?.(i, m)} onRemoveStop={i => p.onRemoveStop?.(i)} onRemoveAvoided={i => p.onRemoveAvoided?.(i)}/>
);

/** "+ Stop" and "Avoid". With a list to open, they open it once there is something in it. */
function PlaceButtons(p: Pick<RouteBodyProps, 'lang' | 'to' | 'stops' | 'avoided' | 'onPick' | 'onPlaces'>) {
    const stops = p.stops?.length ?? 0, avoided = p.avoided?.length ?? 0, any = stops + avoided > 0;
    if (!p.onPlaces && any) return <div className="mt-2"><AddMore lang={p.lang} stops={stops} avoided={avoided} onStop={() => p.onPick('stop')} onAvoid={() => p.onPick('avoid')}/></div>;
    return <StopButtons lang={p.lang} stops={stops} avoided={avoided} off={!p.to && !any}
                        onStop={() => stops ? p.onPlaces?.() : p.onPick('stop')} onAvoid={() => avoided ? p.onPlaces?.() : p.onPick('avoid')}/>;
}

/** The phone's top card: back (minimises the route), From and To with swap, and the mode chips. */
export function RouteCard(p: RouteBodyProps & {onBack: () => void; onSwap?: () => void; cardRef?: Ref<HTMLElement>}) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <section ref={p.cardRef} aria-label={t('route.title')} data-testid="route-card"
                 className="absolute z-[1100] left-2 right-2 top-[calc(0.5rem+env(safe-area-inset-top))] p-1.5 rounded-sheet bg-surface text-ink shadow-sheet border border-separator">
            <div className="flex items-start gap-1">
                <IconButton label={t('route.back')} onClick={p.onBack}><BackIcon size={20}/></IconButton>
                <div className="flex-1 min-w-0"><RoutePoints {...p} compact/></div>
            </div>
            {/* the whole width: on a 375 px phone the three chips then fit in one row. Not while a place is chosen: the map needs the room. */}
            {!p.picker && p.stops && <div className="mt-1"><PlaceButtons {...p}/></div>}
            {!p.picker && <div className="mt-1"><RouteModes {...p}/></div>}
        </section>
    );
}

/** From and To exchanged: the old destination becomes the start (a tapped point, not My location), and
 *  the old start becomes the destination once it is known. */
export function swapPoints(from: FromPoint, to: LatLon | null): {from: FromPoint; to: LatLon | null} {
    return {from: {kind: 'map', at: to}, to: from.at};
}
export const canSwap = (from: FromPoint, to: LatLon | null) => from.at !== null || to !== null;

/** What Back, Esc and the close button do: while choosing a point they cancel the choice and stay. */
/** Space the map keeps free around a fitted route, in px. The phone's card (top) and steps sheet (bottom), or a
 *  laptop's left panel, take room; at least 120 px of map stays between top and bottom, so the route can be framed. */
export function routeFitPadding(o: {wide: boolean; height: number; cardHeight: number; sheetHeight: number; leftWidth: number}): {top: number; bottom: number; left: number; right: number} {
    let top = o.wide ? 90 : o.cardHeight + 32; // its 8 px from the top, and the round mark of the end
    let bottom = o.wide ? 60 : o.sheetHeight + 20;
    const room = Math.max(0, o.height - 120);
    if (top + bottom > room) {
        const k = room / (top + bottom);
        top = Math.floor(top * k);
        bottom = Math.floor(bottom * k);
    }
    return {top, bottom, left: o.wide ? o.leftWidth + 16 : 40, right: o.wide ? 40 : 40};
}

export function leaveRouteWindow(picking: Which | null, onPicking: (w: Which | null) => void, onClose: () => void): 'stay' | void {
    if (picking) { onPicking(null); return 'stay'; }
    onClose();
}

/** What a new route starts with. `lift`: `to` is a place on this lift, and the way leads to its bottom station. */
export interface RouteInitial {/** The way to keep to (route/useWays.ts, Plan). */ keep?: readonly string[]; lift?: AimedLift; from?: LatLon; to?: LatLon; mode?: Mode; noLifts?: boolean; sunny?: boolean; stops?: LatLon[]; pauses?: number[]; avoided?: Avoided[];
    /** The way that a split group agreed on: over groomed slopes only, and its stops are just points on the way that nobody is told of. */
    agreed?: boolean}
/** A stop or a place to avoid from another card; a new object each time. `kind`: what was tapped, when the card knows. `lift`: a stop there is at its bottom station. */
export interface AddPlace {what: 'stop' | 'avoid'; at: LatLon; kind?: AvoidKind; name?: string | null; lift?: AimedLift}
/** The route as the rest of the app sees it. `stops`: what its stops are called. */
export interface PlannedRoute {route: RouteOk; to: LatLon; depart: Date; stops: string[]}

export interface RouteSheetProps {
    map: maplibregl.Map | null;
    manifest: Manifest;
    open: boolean;
    /** Another sheet is on top: the route stays planned and drawn, but no panel shows and the back button is not held. */
    covered: boolean;
    /** The route is the top sheet. On a laptop it stays beside the friends panel, a pin or a segment card, which then hold the back-button entry instead. */
    onTop?: boolean;
    onClose: () => void;
    initial?: RouteInitial;
    /** Which point the next map tap sets (held by SkiMap, which gives it to the map). */
    picking: Which | null;
    onPicking: (which: Which | null) => void;
    /** Which point is still missing: a tap on the map sets it without a tap on its field first. */
    onWants?: (which: Which | null) => void;
    /** Phones: to the search for a ski area, when the map shows none. */
    onSearch?: () => void;
    /** A map tap that answered `picking`; a new object per tap. */
    picked: {which: Which; at: LatLon} | null;
    /** Share route or arrival; the app builds the link and says "Link copied". */
    onShare: (link: SharedLink) => void;
    /** The route is being followed: From is the latest fix, the map is not refitted, no position is asked for. */
    following: boolean;
    onGo: () => void;
    /** The latest fix while following, and how many of the route's stops lie behind, `until`: the end (ms) of the break that begins there. A new object re-plans from there (same To, mode and No lifts). */
    fix: {at: LatLon; passed: number; until: number | null} | null;
    add?: AddPlace | null;
    /** Tells the person something in a word. */
    onSay?: (k: StringKey) => void;
    /** Gets what chooses a way by its line on the map. */
    wayTap?: {current: ((i: number) => void) | null};
    /** The planned route and where it goes (null: none, or no way). Reported whenever it is computed anew. */
    /** `settled` is false while nothing has been computed yet (data loading, no start); true once there is a plan or "no way". */
    onComputed: (r: PlannedRoute | null, settled: boolean) => void;
    /** Send the destination to the group as the meeting point (absent: no group to tell). */
    onSendToGroup?: (m: {at: LatLon; mode: Mode; noLifts: boolean}) => void;
    /** From 640 px the route is a left panel instead of a bottom sheet (default: phone). */
    wide?: boolean;
    /** Width of the left panel in px (chromeLayout's `leftWidth`). */
    leftWidth?: number;
    /** Phone: the height of the top card in px while it shows, else 0, so the map controls can sit below it. */
    onCardHeight?: (h: number) => void;
    /** Phones: the bar the planner becomes when it is put away (BottomSheet's `bar`). */
    bar?: {face: ReactNode; height: number; bottom: number};
    /** The person's own speed; null: everybody's times. */
    pace?: Pace | null;
    /** What is open (status/useStatus.ts). */
    status?: Status;
}

/** West, south, east, north of the steps. A person who is already there has a way without steps: null, because the
 *  map throws on an empty box and that would take the whole app down. */
export function routeBounds(steps: {coords: Step['coords']}[]): [number, number, number, number] | null {
    const all = steps.flatMap(s => s.coords);
    if (!all.length) return null;
    const lons = all.map(c => c[0]), lats = all.map(c => c[1]);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/** About how tall the phone's sheet is once it has shrunk, with the ways to choose from and the iPhone's home bar. */
const SMALL_SHEET_PX = 200;

type Box = [number, number, number, number];
const inside = (a: Box, b: Box) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
const lonLat = ([lat, lon]: LatLon): [number, number] => [lon, lat];

/** Plans a way over lifts and recorded descents between two points and draws it on the map. */
export default function RouteSheet({map, manifest, open, covered, onClose, initial, picking, onPicking, picked, onShare, following, onGo, fix, add = null, onSay, wayTap, onComputed, onSendToGroup, onWants, onSearch, wide = false, leftWidth = 420, onCardHeight, onTop = true, pace = null, status, bar}: RouteSheetProps) {
    const {t, lang} = useLang();
    // Back while choosing a point on the map cancels the choice and keeps the window. On a laptop the
    // side panel holds the back-button entry itself (same handler), so this one is off.
    const [listOpen, setListOpen] = useState(false);
    const leave = () => {
        if (listOpen && !picking && !wide) { setListOpen(false); return 'stay' as const; }
        return leaveRouteWindow(picking, onPicking, onClose);
    };
    useBackClose(open && !covered && !wide, leave);
    const [from, setFrom] = useState<FromPoint>(() => initial?.from ? {kind: 'map', at: initial.from} : {kind: 'location', at: null});
    const [to, setTo] = useState<LatLon | null>(initial?.to ?? null);
    /** The lift that `to` is on, until the network has told where it begins. */
    const [aim, setAim] = useState<AimedLift | null>(initial?.lift ?? null);
    const [mode, setMode] = useState<Mode>(initial?.mode ?? 'fastest');
    const [noLifts, setNoLifts] = useState(initial?.noLifts ?? false);
    const [sunny, setSunnyState] = useState(() => initial?.sunny ?? readSunny());
    const setSunny = (v: boolean) => {
        setSunnyState(v);
        try { localStorage.setItem(SUNNY_KEY, v ? '1' : '0'); } catch { /* private mode */ }
    };
    const [close, setCloseState] = useState(readClose);
    const [leaveAt, setLeaveAt] = useState<string | null>(null);
    /** Counts the times the clock is read again. */
    const [again, setAgain] = useState(0);
    const [noLocation, setNoLocation] = useState<false | 'hint' | 'failed'>(false);
    const {places, setPlaces, ahead, pausesAhead} = usePlaces(initial);
    const {stops, pauses, avoided, done} = places;
    const [until, setUntil] = useState<number | null>(null);

    const setClose = (v: string) => {
        setCloseState(v);
        try { localStorage.setItem(CLOSE_KEY, v); } catch { /* private mode */ }
    };

    // The router's data loads when the sheet first opens: routes.json and the area files of the From and To points.
    const [agreed, setAgreed] = useState(!!initial?.agreed);
    // Another end or another kind of route is this person's own: the points of the agreed way must not pull it there.
    useEffect(() => {
        if (!agreed || (to === initial?.to && mode === initial?.mode && noLifts === initial?.noLifts)) return;
        setAgreed(false);
        setPlaces(p => ({...p, stops: [], pauses: [], done: 0}));
    }, [agreed, to, mode, noLifts, initial, setPlaces]);
    const {graph: all, failed: loadFailed} = useRouteGraph(manifest, open, from.at, to, stops, pace);
    const graph = useMemo(() => all && agreed ? groomed(all) : all, [all, agreed]);
    const avoid = useMemo(() => graph ? closedEdges(graph, avoided) : new Set<number>(), [graph, avoided]);

    const ends = useMemo(() => open ? [from.at, to, ...stops].filter(p => p !== null) : [], [open, from.at, to, stops]);
    const reportedAt = useClosedAround(ends, manifest.areas ? tileUrl(manifest, 'areas') : undefined, status);
    const allShut = useMemo(() => graph ? reportedOn(graph, reportedAt) : [], [graph, reportedAt]);
    const known = status?.own.open, off = !!status?.own.off;
    const shut = useMemo(() => off ? [] : allShut.filter(r => !r.lines.some(l => known?.has(l))), [allShut, known, off]);

    const hasSun = !!(manifest.sun || manifest.suneu);
    const {status: sunStatus, field} = useRouteSun({manifest, enabled: open && hasSun && (sunny || to !== null), at: from.at});
    // Moving is no change of plan: the way that was chosen stays chosen.
    const intent = JSON.stringify([following || from.kind === 'location' ? 'me' : from.at, to, mode, noLifts, sunny, stops, avoided, [...known ?? []], off]);
    const {computed, choose: chooseWay} = useWays({graph, open, from: from.at, to: aim ? null : to, mode, noLifts, sunny, field, sunStatus, stops: ahead, pauses: pausesAhead, through: agreed, avoid, shut, leave: leaveAt, close, following, until, again, intent, keep: initial?.keep});

    // "My location" asks for a position. Only the newest request counts, and a late failure leaves a
    // start the person tapped meanwhile alone.
    const fromKind = useRef(from.kind);
    fromKind.current = from.kind;
    const hadFix = useRef(false);
    hadFix.current = from.kind === 'location' && from.at !== null;
    const request = useRef(0);
    const refreshLocation = useCallback((manual: boolean) => {
        const mine = ++request.current;
        setNoLocation(false);
        locate().then(at => { if (mine === request.current) setFrom(f => afterLocate(f, at)); }).catch(() => {
            if (mine !== request.current) return;
            if (fromKind.current === 'location' && !hadFix.current) setNoLocation(manual ? 'failed' : 'hint');
            setFrom(f => afterLocate(f, null));
        });
    }, []);
    const useLocation = useCallback(() => {
        setFrom({kind: 'location', at: null});
        refreshLocation(true);
    }, [refreshLocation]);
    // Every time the sheet opens with My location, ask again: skiers move.
    // While following, the follow layer is the source of the position.
    const followingRef = useRef(following);
    followingRef.current = following;
    // `open` stays true while the route is minimised, so ask when the sheet becomes visible.
    const visible = open && !covered;
    const keptRef = useRef(false);
    keptRef.current = computed !== null;
    const wasVisible = useRef(visible);
    useEffect(() => {
        const was = wasVisible.current;
        wasVisible.current = visible;
        if (shouldRefreshDepart({visible, wasVisible: was, kept: keptRef.current})) setAgain(n => n + 1);
    }, [visible]);
    useEffect(() => {
        if (shouldAskLocation({visible, fromKind: fromKind.current, following: followingRef.current, kept: keptRef.current})) refreshLocation(false);
    }, [visible, refreshLocation]);
    /** A fix counts its passed stops once, and never for a route that was opened after it. */
    const countedFix = useRef(fix);
    useEffect(() => {
        if (!following) return;
        request.current++; // an answer still on its way must not move the start
        setNoLocation(false);
        setFrom(f => ({kind: 'location', at: fix?.at ?? f.at}));
        setUntil(fix?.until ?? null); // together with the start and the stops: one new plan, not two
        if (fix === countedFix.current) return;
        countedFix.current = fix;
        if (fix?.passed) setPlaces(p => ({...p, done: Math.min(p.stops.length, p.done + fix.passed)}));
    }, [following, fix, setPlaces]);
    // The stops already behind are no part of a plan made after the way was left.
    useEffect(() => { if (!following) setPlaces(dropDone); }, [following, setPlaces]);

    const huts = useHutList(manifest.huts ? tileUrl(manifest, 'huts') : undefined, open);
    // A place chosen by its name keeps that name: the nearest one can be the slope beside the lift.
    const [names, setNames] = useState<Record<string, string>>({});
    const nameOf = useCallback((at: LatLon) => {
        const chosen = names[placeKey(at)];
        if (chosen) return chosen;
        const hut = hutAt(huts, at);
        return hut ? hut.name ?? t(HUT_LABEL[hut.kind]) : (graph && nearestName(graph, at)) ?? t('route.pointOnMap');
    }, [names, graph, huts, t]);

    useEffect(() => {
        if (!aim || !graph || !to) return;
        const foot = liftFoot(graph, aim, to) ?? to;
        setNames(n => ({...n, [placeKey(foot)]: aim.name}));
        setTo(foot);
        setAim(null);
    }, [aim, graph, to]);

    const stopNames = useRef<string[]>([]);
    stopNames.current = agreed ? [] : ahead.map(nameOf);

    const toRef = useRef(to);
    toRef.current = to;
    const reported = useRef(onComputed);
    reported.current = onComputed;
    useEffect(() => {
        reported.current(computed && computed.result.ok && toRef.current ? {route: computed.result, to: toRef.current, depart: computed.depart, stops: stopNames.current} : null, computed !== null);
    }, [computed]);

    const closed = useMemo(
        () => computed && computed.result.ok ? liftsCloseFlag(computed.result, computed.depart, close) : [],
        [computed, close],
    );
    const reports = useMemo((): RouteReports | undefined => {
        const way = computed?.ways[computed.at];
        if (!way || !graph || !status || off || computed.depart.toDateString() !== status.now.toDateString()) return undefined;
        const used = [...way.used.keys()];
        return {out: computed.shut.out, on: computed.shut.only ? reportedIn(graph, used, shut) : [], mine: reportedIn(graph, used, allShut.filter(r => !shut.includes(r))),
            now: status.now, onMark: (r, isOpen) => status.own.mark(r.lines, isOpen)};
    }, [computed, graph, status, off, shut, allShut]);
    const infos = useMemo((): WayInfo[] => {
        if (!computed) return [];
        const sun = computed.sun, when = (typeof sun === 'object' && sun && 'day' in sun && sun.day) || computed.depart;
        return computed.ways.map(({result}) => ({way: result, sun: field && sunOn(result, field, when), closed: liftsCloseFlag(result, computed.depart, close).length > 0}));
    }, [computed, field, close]);

    // Drawing: route and markers while open; cleared on close.
    // While following, the last good route stays drawn when a re-route finds no way.
    const lastOk = useRef<RouteResult | null>(null);
    if (!following) lastOk.current = null;
    else if (computed && computed.result.ok) lastOk.current = computed.result;
    // The ways that are not chosen are there to choose from: only while the route window is.
    const choosing = open && !covered && !picking && !following;
    const others = useMemo(() => choosing && computed ? computed.ways.map((way, i) => ({way: way.result, i})).filter(({i}) => i !== computed.at) : [], [choosing, computed]);
    const drawnWay = useRef<string | null>(null);
    const draw = useCallback(() => {
        if (!map) return;
        // Following redraws the route on the way: that one is just there. A new plan draws itself from A to B, and so does another way of it.
        const way = computed && `${computed.id} ${computed.at}`;
        const ends = !following && way !== drawnWay.current && from.at && to ? [from.at, ...(agreed ? [] : ahead), to].map(lonLat) : undefined;
        const pins: Pin[] = [];
        if (open) {
            for (const a of avoided) pins.push({at: a.at, label: null, kind: 'avoid'});
            if (!agreed) stops.forEach((at, i) => { if (i >= done) pins.push({at, label: String(i + 1), kind: 'stop'}); });
            if (from.at) pins.push({at: from.at, label: 'A'});
            if (to) pins.push({at: to, label: 'B'});
        }
        // A route link can be here before the map's style is, on a slow phone or in a tab in the background.
        try {
            setRoute(map, routeToDraw(open, computed, following, lastOk.current), ends, others.map(o => o.way));
            drawAvoided(map, open && graph ? closedLines(graph, avoid) : []);
            setPins(map, pins);
            drawnWay.current = way;
        } catch { /* style not ready: styledata comes */ }
    }, [map, open, computed, following, from.at, to, stops, done, ahead, avoided, avoid, graph, others, agreed]);
    useEffect(draw, [draw]);
    // A style change (language, layer) can drop the layers, and the style may still be loading: draw then.
    useEffect(() => {
        if (!map || !open) return;
        const again = () => { if (!map.getSource('route')) draw(); };
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, open, draw]);

    // The minutes of the other ways on their lines.
    useEffect(() => {
        if (!map || !computed || !others.length) return;
        const shown = computed.ways[computed.at].result;
        const taken: [number, number][] = [];
        return showWayMarks(map, others.flatMap(({way, i}) => {
            const at = markPlace(way, [shown, ...others.filter(o => o.i !== i).map(o => o.way)], taken);
            if (at) taken.push(at);
            return at ? [{at, text: format(t('route.minutes'), {n: minutes(moving(way))}), onTap: () => chooseWay(i)}] : [];
        }));
    }, [map, computed, others, chooseWay, t]);
    // A tap on a line names it by its place among the lines drawn.
    if (wayTap) wayTap.current = k => { const o = others[k]; if (o) chooseWay(o.i); };

    // Show the whole route above the sheet, once per route: reopening the sheet keeps the person's view.
    const fitted = useRef<string | null>(null);
    /** What the map was fitted to, until the other ways are there too. */
    const fittedTo = useRef<Box | null>(null);
    const small = useRef<string | undefined>(undefined);
    const sheetTop = useRef<number | null>(null);
    const onSheetBox = useCallback((box: SheetBox | null) => { sheetTop.current = box?.top ?? null; }, []);
    const plan = computed?.result.ok && !following ? planKey(from.kind, computed.for) : undefined;
    useEffect(() => {
        const shrinks = plan !== small.current;
        small.current = plan;
        if (!map || !open || !computed || !computed.result.ok || followingRef.current) return;
        const key = routeFit(fitted.current, computed.for);
        if (key === null && !(computed.settled && fittedTo.current)) return;
        if (key !== null) fitted.current = key;
        const b = routeBounds(computed.ways.flatMap(w => w.result.steps));
        // The first way is shown at once. When the other ways are there, the map moves again only if one of them would be cut off.
        const cut = key !== null || (b !== null && !inside(b, fittedTo.current!));
        fittedTo.current = computed.settled ? null : b;
        if (!b || !cut) return;
        const phone = window.innerWidth < 640;
        // The sheet shrinks for a new way at this moment, so its height cannot be measured yet.
        const sheetHeight = shrinks || sheetTop.current === null ? SMALL_SHEET_PX : Math.max(SMALL_SHEET_PX, window.innerHeight - sheetTop.current);
        const pad = routeFitPadding({wide: !phone, height: window.innerHeight - safeAreaTop(), cardHeight: cardHeight.current || 150, sheetHeight, leftWidth});
        map.fitBounds(b, fitOptions(map, {
            padding: clearOf({...pad, top: padTop(pad.top, safeAreaTop())}, coveredEdges(), window.innerWidth, window.innerHeight),
            maxZoom: 16, duration: 600,
        }));
    }, [map, open, computed]); // eslint-disable-line react-hooks/exhaustive-deps

    const shareRoute = from.at && to ? () => onShare({kind: 'route', from: from.at!, to, mode, noLifts, ...(sunny ? {sunny: true as const} : {}),
        ...(ahead.length ? {stops: ahead, pauses: pausesAhead} : {}), ...(avoided.length ? {avoided} : {})}) : undefined;
    const shareArrival = to && computed && computed.result.ok ? () => {
        const r = computed.result;
        if (!r.ok) return;
        onShare({kind: 'pin', at: to, label: t('share.pinDefault'), time: arrival(computed.depart, r.total)});
    } : undefined;

    const sendToGroup = onSendToGroup && to && computed && computed.result.ok ? () => onSendToGroup({at: to, mode, noLifts}) : undefined;

    useEffect(() => { if (!open) { onPicking(null); setListOpen(false); } }, [open, onPicking]);
    // A point far from every slope is still to be chosen: somebody who plans at home has their start there.
    const astray: Which | null = !computed || computed.result.ok || computed.trouble ? null
        : computed.result.reason === 'start-off-network' ? 'from' : computed.result.reason === 'end-off-network' ? 'to' : null;
    const wants: Which | null = !open || covered || following || picking ? null : !from.at && from.kind === 'map' ? 'from' : !to ? 'to' : astray;
    const far = useFarOut(map, wants !== null || picking !== null), farOut = far && wants !== null, farOutPick = far && picking !== null;
    useEffect(() => { onWants?.(wants); return () => onWants?.(null); }, [wants, onWants]);
    /** False: it cannot be, and the person was told why. */
    const put = (next: Places | StringKey): boolean => {
        if (typeof next === 'string') { onSay?.(next); return false; }
        setPlaces(next);
        return true;
    };
    const choose = (which: Which, at: LatLon, name?: string | null, kind?: AvoidKind) => {
        if (which === 'avoid' && !graph) return;
        // Nothing to avoid under the tap: the next tap can be a better one.
        if (which === 'stop') setAgreed(false);
        if (which === 'stop' ? !put(addStop(agreed ? {...places, stops: [], pauses: [], done: 0} : places, at)) : which === 'avoid' && !put(addAvoided(places, graph!, at, kind))) return;
        if (name) setNames(n => ({...n, [placeKey(at)]: name}));
        if (which === 'from') { setFrom({kind: 'map', at}); setNoLocation(false); } else if (which === 'to') { setTo(at); setAim(null); }
        setListOpen(false);
        onPicking(null);
    };
    // A map tap while picking, and a place added from another card. One that was there before this route is not for it.
    const chooseRef = useRef(choose);
    chooseRef.current = choose;
    const seen = useRef({picked, add});
    useEffect(() => {
        if (!picked || seen.current.picked === picked) return;
        seen.current.picked = picked;
        chooseRef.current(picked.which, picked.at);
    }, [picked]);
    useEffect(() => {
        if (!add || seen.current.add === add) return;
        seen.current.add = add;
        const foot = add.what === 'stop' && add.lift && graph ? liftFoot(graph, add.lift, add.at) : null;
        chooseRef.current(add.what, foot ?? add.at, add.name, add.kind);
    }, [add]); // eslint-disable-line react-hooks/exhaustive-deps
    const mark = useRef<HTMLDivElement>(null);
    const [cardBottom, setCardBottom] = useState(0);
    const picker = picking ? <PlacePicker key={picking} graph={graph} huts={huts} avoid={picking === 'avoid'} onPick={(at, name, kind) => choose(picking, at, name, kind)}
        centre={() => placeUnder(map, mark.current)}/> : undefined;
    const goable = !following && !!computed && computed.result.ok;
    const steepSmall = computed?.result.ok ? steepestPart(computed.result.steps, mode) : undefined;
    const swap = following ? undefined : () => {
        const sw = swapPoints(from, to);
        request.current++; // an answer still on its way must not move the start
        setNoLocation(false);
        setFrom(sw.from);
        setTo(sw.to);
        setAim(null);
        setPlaces(reverseStops);
    };

    // Phone: the top card shows while the route is open (also while picking a point, so the person can switch
    // between From and To), and tells the app how tall it is so the map controls sit below it.
    const cardShown = open && !covered && !wide;
    const card = useRef<HTMLElement>(null);
    const cardHeight = useRef(0);
    usePiece(card, POINTS, cardShown);
    // Before it is painted: the search row and the map controls find their place under it.
    useLayoutEffect(() => {
        const el = card.current;
        if (!cardShown || !el) { cardHeight.current = 0; onCardHeight?.(0); return; }
        const report = () => {
            const box = el.getBoundingClientRect();
            cardHeight.current = Math.ceil(box.height);
            setCardBottom(Math.ceil(box.bottom));
            onCardHeight?.(cardHeight.current);
        };
        report();
        if (typeof ResizeObserver === 'undefined') return () => onCardHeight?.(0);
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => { ro.disconnect(); onCardHeight?.(0); };
    }, [cardShown, onCardHeight]);

    const passed = computed?.result.ok ? computed.result.stops ?? [] : [];
    const resting = following && until !== null && until > Date.now() ? hhmm(new Date(until)) : null;
    const stopRows: StopRow[] = stops.map((at, i) => ({name: nameOf(at), done: i < done, pause: pauses[i],
        ...(computed && i >= done && passed[i - done] ? timesAt(computed.depart, passed[i - done]) : {time: null, leaves: i === done - 1 ? resting : null})}));
    const avoidRows: AvoidRow[] = avoided.map(a => ({kind: a.kind, name: names[placeKey(a.at)] ?? (graph && avoidedName(graph, a)) ?? t(a.kind === 'lift' ? 'route.lift' : 'route.ski')}));
    const trouble: Trouble | null = computed?.trouble?.kind === 'stop' ? agreed ? null : {...computed.trouble, stop: computed.trouble.stop + done} : computed?.trouble ?? null;
    const list = {
        lang, stops: stopRows, avoided: avoidRows, onPick: onPicking,
        onSwapStops: (i: number) => setPlaces(p => swapStops(p, i)), onPause: (i: number, m: number) => setPlaces(p => setPause(p, i, m)), onRemoveStop: (i: number) => setPlaces(p => removeStop(p, i)),
        onRemoveAvoided: (i: number) => setPlaces(p => ({...p, avoided: p.avoided.filter((_, k) => k !== i)})),
    };

    const result = computed?.result ?? null;
    const body = {
        ...list, ...(agreed ? {stops: undefined} : {}), reports, useStatus: !off, onUseStatus: status && allShut.length ? (v: boolean) => status.own.setOff(!v) : undefined, ways: infos, way: computed?.at ?? 0, onWay: chooseWay, trouble, onPlaces: wide ? undefined : () => setListOpen(true),
        onTrouble: () => trouble && setPlaces(p => trouble.kind === 'stop' ? removeStop(p, trouble.stop) : {...p, avoided: []}),
        from, to, mode, noLifts, close, sunny, onSunny: hasSun ? setSunny : undefined, sun: computed?.sun ?? null,
        pace, result: agreed && result?.ok ? {...result, stops: undefined} : result, depart: computed?.depart ?? new Date(), closed,
        noLocation, farOut, nameOf, loadFailed, loading: !graph && !loadFailed,
        onLocation: useLocation, onMode: setMode, onNoLifts: setNoLifts, onClose: setClose, leave: leaveAt, onLeave: following ? undefined : setLeaveAt, departs: computed?.why, picker,
        onShareRoute: shareRoute, onShareArrival: shareArrival, onSendToGroup: sendToGroup,
        onWithoutLifts: () => setNoLifts(true), onShowFastest: () => setMode('fastest'), onSwap: swap,
    };
    // A point is still missing, or the way is being looked for: the sheet stays at one line, so that the map can be tapped.
    const waiting = open && !following && (!computed || astray !== null) && !loadFailed;
    const ask = wants === 'from' ? t(noLocation === 'hint' ? 'route.locationHint' : 'route.tapStart') : wants === 'to' ? t('route.tapEnd') : '…';
    const go = goable ? <Button full data-testid="go" onClick={onGo}>{t('follow.go')}</Button> : undefined;

    return (
        <>
            {open && !covered && picking && <MapCross markRef={mark} inset={wide ? {left: leftWidth} : {top: cardBottom, bottom: 76}}/>}
            {open && !covered && picking && (
                <div role="status" className="absolute z-[1100] left-2 right-2 bottom-4 sm:left-auto sm:right-2 sm:w-[380px] flex items-center gap-3 rounded-sheet glass text-ink p-2 pl-4 shadow-control">
                    <span className="flex-1 min-w-0 text-body font-semibold">{farOutPick ? t('route.farOut') : picking === 'avoid' ? t('route.tapAvoid') : `${t(`route.${picking}`)}: ${t('route.tapMap')}`}</span>
                    <Button variant="plain" small className="shrink-0" onClick={() => onPicking(null)}>{t('route.cancel')}</Button>
                </div>
            )}
            {wide ? (
                // The panel stays while a point is picked: it sits at the edge and does not cover the map centre.
                <SidePanel open={open && !covered} back={onTop} side="left" title={t('route.title')} width={leftWidth} onClose={leave} footer={go}>
                    <RouteBody {...body}/>
                </SidePanel>
            ) : (
                <>
                    {open && !covered && astray && waiting && <p role="alert" className="sr-only">{t(astray === 'from' ? 'route.startOff' : 'route.endOff')}</p>}
                    {cardShown && <RouteCard {...body} cardRef={card} onBack={onClose}/>}
                    <BottomSheet open={open && !picking && !covered && !listOpen} onClose={onClose} title={t('route.title')} size="resizable" memory="route" footer={go} onBox={onSheetBox} folds bar={bar}
                                 small={goable && computed?.result.ok ? {
                                     above: infos.length > 0 && <div data-shared className="mb-1"><WayBoxes lang={lang} ways={infos} chosen={computed.at} onChoose={chooseWay}/></div>,
                                     text: routeSummary(computed.result, computed.depart, t), note: smallNote({pause: computed.result.pause, departs: computed.why, depart: computed.depart, closed, steep: steepSmall && steepText('route.small.steep', steepSmall, t), shut: !!reports?.on.length, out: reports?.out.map(r => reportedName(r, t)).join(', ')}, new Date(), t),
                                     action: <Button data-testid="go" className="shrink-0" onClick={onGo}>{t('follow.go')}</Button>,
                                 } : waiting ? farOut ? {text: t('route.farOut'), note: t('route.farOutHow'), action: onSearch && <Button className="shrink-0" onClick={onSearch}>{t('route.search')}</Button>} : astray ? {text: t(astray === 'from' ? 'route.startOff' : 'route.endOff'), note: ask} : {text: ask} : undefined}
                                 shrink={plan ?? (waiting ? 'waiting' : undefined)}>
                        {/* the answer first: under the switches it would be below the edge of the sheet */}
                        <RouteSteps {...body}>
                            <RouteSwitches {...body}/>
                            <RouteTimes {...body}/>
                        </RouteSteps>
                    </BottomSheet>
                    <BottomSheet open={open && !picking && !covered && listOpen} onClose={() => setListOpen(false)} title={t('route.places')}
                                 footer={<AddMore lang={lang} stops={stops.length} avoided={avoided.length} onStop={() => onPicking('stop')} onAvoid={() => onPicking('avoid')}/>}>
                        <PlacesList {...list}/>
                    </BottomSheet>
                </>
            )}
        </>
    );
}

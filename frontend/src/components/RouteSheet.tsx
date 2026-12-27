import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref} from 'react'
import type maplibregl from 'maplibre-gl'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import {padTop, safeAreaTop} from '../ui/safeArea'
import {clearOf, covered as coveredEdges} from '../ui/freeMap'
import {radioKeys, radioTab} from '../ui/radioKeys'
import {tileUrl, type Manifest} from '../map/manifest'
import {fitOptions} from '../map/bearing'
import {locate} from '../map/position'
import {OTHER_COLOR, setPins, setRoute, stepColor} from '../map/routeLayer'
import type {RouteOk} from '../route/follow'
import {useRouteGraph} from '../route/useRouteGraph'
import type {Pace} from '../day/pace'
import {useRouteSun} from '../route/useRouteSun'
import {sunRoute, type SunAnswer} from '../sun/routeSun'
import {liftsCloseFlag, route, nearestName, type LatLon, type Mode, type RouteResult, type Step} from '../route/graph'
import {departure, type Departure} from '../route/plan'
import type {SharedLink} from '../route/share'
import {Button, IconButton} from '../ui/Button'
import {SwitchRow} from '../ui/SwitchRow'
import {fieldClass} from '../ui/field'
import {BackIcon, LocateIcon, SwapIcon} from '../ui/icons'
import SidePanel from '../ui/SidePanel'
import BottomSheet from './BottomSheet'
import MapCross, {placeUnder} from './MapCross'
import PlacePicker from './PlacePicker'
import {HUT_LABEL, hutAt} from '../map/huts'
import {useHutList} from '../map/useHuts'
import type {SheetBox} from '../map/keepInView'
import {useBackClose} from './useBackClose'

const CLOSE_KEY = 'skimap-lifts-close'
const DEFAULT_CLOSE = '16:00'
const SUNNY_KEY = 'skimap.sunny'
const MODES: {mode: Mode; key: StringKey}[] = [
    {mode: 'fastest', key: 'route.fastest'}, {mode: 'blue', key: 'route.blue'}, {mode: 'red', key: 'route.red'},
]

export type Which = 'from' | 'to';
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

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
/** The start and the minutes as they are shown, added up: "09:00" and "11 min" never arrive at "09:10". */
const arrival = (depart: Date, seconds: number) => hhmm(new Date(Math.floor(depart.getTime() / 60000) * 60000 + minutes(seconds) * 60000));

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
export function routeFit(last: string | null, r: {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean; sunnier?: boolean}): string | null {
    const p = (a: LatLon) => `${a[0].toFixed(4)},${a[1].toFixed(4)}`;
    const key = `${p(r.from)}|${p(r.to)}|${r.mode}|${r.noLifts ? 1 : 0}${r.sunnier ? '|sun' : ''}`;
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
        min: minutes(r.total), lifts: r.lifts, time: arrival(depart, r.total),
    });
}

/** "18 min · 2 lifts", for the minimised bar: no arrival time, which would be stale by the time it is read. */
export function routeBarSummary(r: RouteOk, t: (k: StringKey) => string): string {
    return format(t(r.lifts === 0 ? 'route.bar.summaryNone' : r.lifts === 1 ? 'route.bar.summaryOne' : 'route.bar.summary'), {min: minutes(r.total), lifts: r.lifts});
}

/** A kept route that becomes visible again leaves from now: its clock is refreshed, its start point is not. */
export function shouldRefreshDepart(o: {visible: boolean; wasVisible: boolean; kept: boolean}): boolean {
    return o.visible && !o.wasVisible && o.kept;
}

/** A point, to look up the name it was chosen by. */
export const placeKey = ([lat, lon]: LatLon): string => `${lat},${lon}`;

/** What the way goes between: another one when a new start or destination is chosen, not when the person moves or changes an
 *  option. The phone's sheet shrinks for each. */
export const planKey = (fromKind: FromPoint['kind'], r: {from: LatLon; to: LatLon}): string =>
    `${fromKind === 'location' ? 'me' : placeKey(r.from)}|${placeKey(r.to)}`;

/** The small sheet's second line: what makes the arrival above it no plain "now plus so many minutes". */
export function smallNote(p: {departs?: Departure['why']; depart: Date; closed: number[]}, now: Date, t: (k: StringKey) => string): string | null {
    if (p.departs === 'stopped' || p.departs === 'chosen') return leavesText(p.depart, now, t);
    return p.closed.length > 0 ? t('route.small.closed') : null;
}

const leavesText = (depart: Date, now: Date, t: (k: StringKey) => string) =>
    format(t(sameDay(depart, now) ? 'route.leaveToday' : 'route.leaveTomorrow'), {time: hhmm(depart)});

export function routeToDraw(open: boolean, computed: {result: RouteResult} | null, following: boolean, lastOk: RouteResult | null): RouteResult | null {
    if (!open || !computed) return null;
    return following && !computed.result.ok && lastOk ? lastOk : computed.result;
}

/** `forecast`: the clouds are in it. */
export type RouteSun = (SunAnswer & {forecast: boolean}) | 'loading' | 'none' | 'failed'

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
}

const SELECT = `${fieldClass} flex-1 min-w-0 py-1 text-left leading-tight active:opacity-70`;
const FIELD_TEXT = 'line-clamp-2 [overflow-wrap:anywhere]';
const LABEL = 'block text-footnote font-semibold uppercase text-ink-2';

type PointsProps = Pick<RouteBodyProps, 'lang' | 'from' | 'to' | 'noLocation' | 'nameOf' | 'onPick' | 'onLocation' | 'picker'> & {
    /** The phone card: the labels sit beside the fields, not above them. */
    compact?: boolean;
    /** Swap From and To (absent: the button is off, e.g. while following). */
    onSwap?: () => void;
};
type ModesProps = Pick<RouteBodyProps, 'lang' | 'mode' | 'onMode'>;
type StepsProps = Pick<RouteBodyProps, 'pace' | 'sun' | 'sunny' | 'lang' | 'mode' | 'noLifts' | 'result' | 'depart' | 'departs' | 'closed' | 'loadFailed' | 'loading' | 'onShareRoute' | 'onShareArrival' | 'onSendToGroup'>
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
            {p.noLocation === 'hint' && !p.picker && <p className="m-0 mt-2 text-subhead text-ink-2">{t('route.locationHint')}</p>}
            {p.noLocation === 'failed' && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t('route.noLocation')}</p>}
        </>
    );
}

const CHIP = 'min-h-[44px] px-3.5 rounded-full whitespace-nowrap shrink-0 text-callout font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text active:opacity-70';
const chipTone = (on: boolean) => on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink';

/** Fastest, Up to blue and Up to red: pick one. They wrap when they do not fit. */
export function RouteModes(p: ModesProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    return (
        <div data-testid="route-chips" role="radiogroup" aria-label={t('route.title')} onKeyDown={radioKeys} className="flex flex-wrap items-center gap-2">
            {MODES.map(({mode, key}, i) => (
                <button key={mode} type="button" role="radio" aria-checked={p.mode === mode} tabIndex={radioTab(p.mode === mode, i === 0, true)} onClick={() => p.onMode(mode)}
                        className={`${CHIP} ${chipTone(p.mode === mode)}`}>{t(key)}</button>
            ))}
        </div>
    );
}

/** Avoid lifts and sunny slopes, each in a row of its own so that neither is hidden at the end of the chips. */
function RouteSwitches(p: Pick<RouteBodyProps, 'lang' | 'sunny' | 'onSunny' | 'noLifts' | 'onNoLifts'>) {
    return (
        <>
            <SwitchRow label={STRINGS[p.lang]['route.nolifts']} checked={p.noLifts} onChange={p.onNoLifts}/>
            {p.onSunny && <SwitchRow label={STRINGS[p.lang]['route.sunny']} checked={!!p.sunny} onChange={p.onSunny}/>}
        </>
    );
}

/** The way that a sunny one is compared with, else null. */
export const insteadOf = (sun: RouteSun | null | undefined): RouteOk | null => sun && typeof sun === 'object' && sun.kind === 'sunnier' ? sun.instead : null;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** What the sun does on the way, in one sentence. The share is an estimate, so it is rounded to 5 %. */
export function sunText(sun: RouteSun, depart: Date, t: (k: StringKey) => string): string {
    if (sun === 'loading') return '…';
    if (sun === 'none') return t('route.sun.none');
    if (sun === 'failed') return t('route.sun.failed');
    if (sun.kind === 'unknown') return t('route.sun.unknown');
    if (sun.kind === 'cloud') return t('route.sun.cloud');
    const about = (share: number) => `≈${Math.round(share * 20) * 5}`;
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
    const r = p.result;
    const noRoute = p.mode === 'blue' ? 'route.noneBlue' : p.mode === 'red' ? 'route.noneRed' : 'route.none';
    const failure = r && !r.ok ? ({
        'start-off-network': 'route.startOff', 'end-off-network': 'route.endOff', 'no-route': noRoute,
    } as const)[r.reason] : null;
    return (
        <>
            {p.loading && !r && <p className="m-0 mt-3 text-subhead text-ink-2" role="status">…</p>}
            {p.loadFailed && <p role="alert" className="m-0 mt-3 text-subhead text-danger">{t('route.loadFailed')}</p>}
            {failure && (
                <div className="mt-3 flex flex-col gap-2">
                    <p role="alert" className="m-0 text-body">{t(failure)}</p>
                    {failure === noRoute && p.mode !== 'fastest' && (
                        <Button variant="secondary" onClick={p.onShowFastest}>{t('route.showFastest')}</Button>
                    )}
                </div>
            )}
            {r && r.ok && (
                <div className="mt-3">
                    {(p.departs === 'stopped' || p.departs === 'chosen') && (
                        <p data-testid="route-leaves" className="m-0 text-subhead text-ink-2">
                            {p.departs === 'stopped' && `${t('route.stopped')} `}
                            {leavesText(p.depart, new Date(), t)}:
                        </p>
                    )}
                    <p className="m-0 text-headline font-bold">
                        {routeSummary(r, p.depart, t)}
                    </p>
                    {p.pace && r.steps.some(s => s.kind === 'ski') && (
                        <p data-testid="route-pace" className="m-0 text-subhead text-ink-2">{t(Math.abs(p.pace.today - 1) < 0.05 ? 'route.ownPace' : 'route.ownPaceToday')}</p>
                    )}
                    {p.sunny && p.sun && <p data-testid="route-sun" className="m-0 text-subhead text-ink-2">{sunText(p.sun, p.depart, t)}</p>}
                    {p.sunny && insteadOf(p.sun) && <p className="m-0 text-subhead text-ink-2"><i aria-hidden="true" className="inline-block w-5 h-1 mr-2 rounded-full align-middle" style={{background: OTHER_COLOR}}/>{t('route.sun.other')}</p>}
                    {r.steepest !== null && (
                        <p className="m-0 text-subhead text-ink-2">
                            {format(t('route.steepest'), {n: `${r.steepestEst ? '≈' : ''}${Math.round(r.steepest)}`})}
                        </p>
                    )}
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
    return (
        <div>
            <ol className="list-none m-0 mt-2 p-0 flex flex-col gap-1">
                {r.steps.map((s, i) => {
                    const board = s.kind === 'lift'
                        ? format(t('route.board'), {time: hhmm(new Date(p.depart.getTime() + s.startOffset * 1000))}) : null;
                    const flagged = p.closed.includes(i);
                    return (
                        <li key={i} className="flex items-center gap-3 min-h-[44px] text-body">
                            <span aria-hidden="true" className="w-1.5 self-stretch rounded-[2px] shrink-0"
                                  style={{background: stepColor(s)}}/>
                            <span className="flex-1 min-w-0">
                                <span className="block break-words line-clamp-2" title={stepLabel(s)}>{stepLabel(s)}</span>
                                {(board || (s.kind === 'ski' && s.grade !== null)) && (
                                    <span className="block text-subhead text-ink-2">
                                        {board}
                                        {s.kind === 'ski' && s.grade !== null && `${s.est ? '≈' : ''}${Math.round(s.grade)}%`}
                                        {flagged && <b className="ml-2 text-danger">{t('route.closed')}</b>}
                                    </span>
                                )}
                            </span>
                            <span className="tabular-nums shrink-0">{format(t('route.minutes'), {n: minutes(s.time)})}</span>
                        </li>
                    );
                })}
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
            <div className="mt-4"><RouteModes {...p}/></div>
            <RouteSwitches {...p}/>
            <RouteTimes {...p}/>
            <RouteSteps {...p}/>
        </>
    );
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

export interface RouteSheetProps {
    map: maplibregl.Map | null;
    manifest: Manifest;
    open: boolean;
    /** Another sheet is on top: the route stays planned and drawn, but no panel shows and the back button is not held. */
    covered: boolean;
    /** The route is the top sheet. On a laptop it stays beside the friends panel, a pin or a segment card, which then hold the back-button entry instead. */
    onTop?: boolean;
    onClose: () => void;
    initial?: {from?: LatLon; to?: LatLon; mode?: Mode; noLifts?: boolean; sunny?: boolean};
    /** Which point the next map tap sets (held by SkiMap, which gives it to the map). */
    picking: Which | null;
    onPicking: (which: Which | null) => void;
    /** Which point is still missing: a tap on the map sets it without a tap on its field first. */
    onWants?: (which: Which | null) => void;
    /** A map tap that answered `picking`; a new object per tap. */
    picked: {which: Which; at: LatLon} | null;
    /** Share route or arrival; the app builds the link and says "Link copied". */
    onShare: (link: SharedLink) => void;
    /** The route is being followed: From is the latest fix, the map is not refitted, no position is asked for. */
    following: boolean;
    onGo: () => void;
    /** The latest fix while following. A new value re-plans from there (same To, mode and No lifts). */
    fixAt: LatLon | null;
    /** The planned route and where it goes (null: none, or no way). Reported whenever it is computed anew. */
    /** `settled` is false while nothing has been computed yet (data loading, no start); true once there is a plan or "no way". */
    onComputed: (r: {route: RouteOk; to: LatLon; depart: Date} | null, settled: boolean) => void;
    /** Send the destination to the group as the meeting point (absent: no group to tell). */
    onSendToGroup?: (m: {at: LatLon; mode: Mode; noLifts: boolean}) => void;
    /** From 640 px the route is a left panel instead of a bottom sheet (default: phone). */
    wide?: boolean;
    /** Width of the left panel in px (chromeLayout's `leftWidth`). */
    leftWidth?: number;
    /** Phone: the height of the top card in px while it shows, else 0, so the map controls can sit below it. */
    onCardHeight?: (h: number) => void;
    /** The person's own speed; null: everybody's times. */
    pace?: Pace | null;
}

/** West, south, east, north of the steps. A person who is already there has a way without steps: null, because the
 *  map throws on an empty box and that would take the whole app down. */
export function routeBounds(steps: {coords: Step['coords']}[]): [number, number, number, number] | null {
    const all = steps.flatMap(s => s.coords);
    if (!all.length) return null;
    const lons = all.map(c => c[0]), lats = all.map(c => c[1]);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/** About how tall the phone's sheet is once it has shrunk, with the iPhone's home bar. */
const SMALL_SHEET_PX = 110;

const NOBODY: LatLon[] = [];

/** Plans a way over lifts and recorded descents between two points and draws it on the map. */
export default function RouteSheet({map, manifest, open, covered, onClose, initial, picking, onPicking, picked, onShare, following, onGo, fixAt, onComputed, onSendToGroup, onWants, wide = false, leftWidth = 420, onCardHeight, onTop = true, pace = null}: RouteSheetProps) {
    const {t, lang} = useLang();
    // Back while choosing a point on the map cancels the choice and keeps the window. On a laptop the
    // side panel holds the back-button entry itself (same handler), so this one is off.
    const leave = () => leaveRouteWindow(picking, onPicking, onClose);
    useBackClose(open && !covered && !wide, leave);
    const [from, setFrom] = useState<FromPoint>(() => initial?.from ? {kind: 'map', at: initial.from} : {kind: 'location', at: null});
    const [to, setTo] = useState<LatLon | null>(initial?.to ?? null);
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
    const [computed, setComputed] = useState<{result: RouteResult; sun: RouteSun | null; depart: Date; why: Departure['why']; for: Parameters<typeof routeFit>[1]} | null>(null);

    const setClose = (v: string) => {
        setCloseState(v);
        try { localStorage.setItem(CLOSE_KEY, v); } catch { /* private mode */ }
    };

    // The router's data loads when the sheet first opens: routes.json and the area files of the From and To points.
    const {graph, failed: loadFailed} = useRouteGraph(manifest, open, from.at, to, NOBODY, pace);

    const hasSun = !!(manifest.sun || manifest.suneu);
    const {status: sunStatus, field} = useRouteSun({manifest, enabled: open && sunny && hasSun, at: from.at});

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
    useEffect(() => {
        if (!following) return;
        request.current++; // an answer still on its way must not move the start
        setNoLocation(false);
        setFrom(f => ({kind: 'location', at: fixAt ?? f.at}));
    }, [following, fixAt]);

    // A map tap while picking.
    useEffect(() => {
        if (!picked) return;
        if (picked.which === 'from') { setFrom({kind: 'map', at: picked.at}); setNoLocation(false); } else setTo(picked.at);
    }, [picked]);

    // The route follows its inputs.
    useEffect(() => {
        if (!open || !graph || !from.at || !to) { setComputed(null); return; }
        const now = new Date(), start = from.at;
        // Until the sun data is here, and where there is none, the plain route shows.
        const plan = (at: Date) => field ? sunRoute(graph, start, to, mode, {noLifts}, field, at) : {result: route(graph, start, to, mode, {noLifts}), sun: null};
        let leaves = departure(now, {leave: following ? null : leaveAt, close, lifts: false});
        let r = plan(leaves.at);
        if (!following && leaves.why === 'now' && r.result.ok && r.result.lifts > 0) {
            const next = departure(now, {leave: null, close, lifts: true});
            if (next.why === 'stopped') {
                leaves = next;
                if (field) r = plan(next.at);
            }
        }
        const depart = leaves.at;
        const sun: RouteSun | null = r.sun && field ? {...r.sun, forecast: field.cloud(('day' in r.sun && r.sun.day) || depart) !== null}
            : sunStatus === 'loading' || sunStatus === 'none' || sunStatus === 'failed' ? sunStatus : null;
        setComputed({result: r.result, sun, depart, why: leaves.why, for: {from: from.at, to, mode, noLifts, sunnier: r.sun?.kind === 'sunnier'}});
    }, [open, graph, from.at, to, mode, noLifts, field, sunStatus, leaveAt, close, following, again]);

    const toRef = useRef(to);
    toRef.current = to;
    const reported = useRef(onComputed);
    reported.current = onComputed;
    useEffect(() => {
        reported.current(computed && computed.result.ok && toRef.current ? {route: computed.result, to: toRef.current, depart: computed.depart} : null, computed !== null);
    }, [computed]);

    const closed = useMemo(
        () => computed && computed.result.ok ? liftsCloseFlag(computed.result, computed.depart, close) : [],
        [computed, close],
    );

    // Drawing: route and markers while open; cleared on close.
    // While following, the last good route stays drawn when a re-route finds no way.
    const lastOk = useRef<RouteResult | null>(null);
    if (!following) lastOk.current = null;
    else if (computed && computed.result.ok) lastOk.current = computed.result;
    const draw = useCallback(() => {
        if (!map) return;
        // Following redraws the route on the way: that one is just there. A planned one draws itself from A to B.
        const ends = !following && from.at && to ? [from.at, to].map(([lat, lon]): [number, number] => [lon, lat]) : undefined;
        const pins: {at: LatLon; label: string | null}[] = [];
        if (open && from.at) pins.push({at: from.at, label: 'A'});
        if (open && to) pins.push({at: to, label: 'B'});
        // A route link can be here before the map's style is, on a slow phone or in a tab in the background.
        try {
            setRoute(map, routeToDraw(open, computed, following, lastOk.current), ends, following ? null : insteadOf(computed?.sun));
            setPins(map, pins);
        } catch { /* style not ready: styledata comes */ }
    }, [map, open, computed, following, from.at, to]);
    useEffect(draw, [draw]);
    // A style change (language, layer) can drop the layers, and the style may still be loading: draw then.
    useEffect(() => {
        if (!map || !open) return;
        const again = () => { if (!map.getSource('route')) draw(); };
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, open, draw]);

    // Show the whole route above the sheet, once per route: reopening the sheet keeps the person's view.
    const fitted = useRef<string | null>(null);
    const small = useRef<string | undefined>(undefined);
    const sheetTop = useRef<number | null>(null);
    const onSheetBox = useCallback((box: SheetBox | null) => { sheetTop.current = box?.top ?? null; }, []);
    const plan = computed?.result.ok && !following ? planKey(from.kind, computed.for) : undefined;
    useEffect(() => {
        const shrinks = plan !== small.current;
        small.current = plan;
        if (!map || !open || !computed || !computed.result.ok || followingRef.current) return;
        const key = routeFit(fitted.current, computed.for);
        if (key === null) return;
        fitted.current = key;
        const b = routeBounds([...computed.result.steps, ...insteadOf(computed.sun)?.steps ?? []]);
        if (!b) return;
        const phone = window.innerWidth < 640;
        // The sheet shrinks for a new way at this moment, so its height cannot be measured yet.
        const sheetHeight = shrinks || sheetTop.current === null ? SMALL_SHEET_PX : window.innerHeight - sheetTop.current;
        const pad = routeFitPadding({wide: !phone, height: window.innerHeight - safeAreaTop(), cardHeight: cardHeight.current || 150, sheetHeight, leftWidth});
        map.fitBounds(b, fitOptions(map, {
            padding: clearOf({...pad, top: padTop(pad.top, safeAreaTop())}, coveredEdges(), window.innerWidth, window.innerHeight),
            maxZoom: 16, duration: 600,
        }));
    }, [map, open, computed]); // eslint-disable-line react-hooks/exhaustive-deps

    const huts = useHutList(manifest.huts ? tileUrl(manifest, 'huts') : undefined, open);
    // A place chosen by its name keeps that name: the nearest one can be the slope beside the lift.
    const [names, setNames] = useState<Record<string, string>>({});
    const nameOf = useCallback((at: LatLon) => {
        const chosen = names[placeKey(at)];
        if (chosen) return chosen;
        const hut = hutAt(huts, at);
        return hut ? hut.name ?? t(HUT_LABEL[hut.kind]) : (graph && nearestName(graph, at)) ?? t('route.pointOnMap');
    }, [names, graph, huts, t]);

    const shareRoute = from.at && to ? () => onShare({kind: 'route', from: from.at!, to, mode, noLifts, ...(sunny ? {sunny: true as const} : {})}) : undefined;
    const shareArrival = to && computed && computed.result.ok ? () => {
        const r = computed.result;
        if (!r.ok) return;
        onShare({kind: 'pin', at: to, label: t('share.pinDefault'), time: arrival(computed.depart, r.total)});
    } : undefined;

    const sendToGroup = onSendToGroup && to && computed && computed.result.ok ? () => onSendToGroup({at: to, mode, noLifts}) : undefined;

    useEffect(() => { if (!open) { onPicking(null); } }, [open, onPicking]);
    const wants: Which | null = !open || covered || following || picking ? null : !from.at && from.kind === 'map' ? 'from' : !to ? 'to' : null;
    useEffect(() => { onWants?.(wants); return () => onWants?.(null); }, [wants, onWants]);
    const choose = (which: Which, at: LatLon, name?: string) => {
        if (name) setNames(n => ({...n, [placeKey(at)]: name}));
        if (which === 'from') { setFrom({kind: 'map', at}); setNoLocation(false); } else setTo(at);
        onPicking(null);
    };
    const mark = useRef<HTMLDivElement>(null);
    const [cardBottom, setCardBottom] = useState(0);
    const picker = picking ? <PlacePicker key={picking} graph={graph} huts={huts} onPick={(at, name) => choose(picking, at, name)}
        centre={() => placeUnder(map, mark.current)}/> : undefined;
    const goable = !following && !!computed && computed.result.ok;
    const swap = following ? undefined : () => {
        const sw = swapPoints(from, to);
        request.current++; // an answer still on its way must not move the start
        setNoLocation(false);
        setFrom(sw.from);
        setTo(sw.to);
    };

    // Phone: the top card shows while the route is open (also while picking a point, so the person can switch
    // between From and To), and tells the app how tall it is so the map controls sit below it.
    const cardShown = open && !covered && !wide;
    const card = useRef<HTMLElement>(null);
    const cardHeight = useRef(0);
    useEffect(() => {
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

    const body = {
        lang, from, to, mode, noLifts, close, sunny, onSunny: hasSun ? setSunny : undefined, sun: computed?.sun ?? null,
        pace, result: computed?.result ?? null, depart: computed?.depart ?? new Date(), closed,
        noLocation, nameOf, loadFailed, loading: !graph && !loadFailed,
        onPick: onPicking, onLocation: useLocation, onMode: setMode, onNoLifts: setNoLifts, onClose: setClose, leave: leaveAt, onLeave: following ? undefined : setLeaveAt, departs: computed?.why, picker,
        onShareRoute: shareRoute, onShareArrival: shareArrival, onSendToGroup: sendToGroup,
        onWithoutLifts: () => setNoLifts(true), onShowFastest: () => setMode('fastest'), onSwap: swap,
    };
    const go = goable ? <Button full data-testid="go" onClick={onGo}>{t('follow.go')}</Button> : undefined;

    return (
        <>
            {open && !covered && picking && <MapCross markRef={mark} inset={wide ? {left: leftWidth} : {top: cardBottom, bottom: 76}}/>}
            {open && !covered && picking && (
                <div role="status" className="absolute z-[1100] left-2 right-2 bottom-4 sm:left-auto sm:right-2 sm:w-[380px] flex items-center gap-3 rounded-sheet glass text-ink p-2 pl-4 shadow-control">
                    <span className="flex-1 min-w-0 text-body font-semibold">{t(picking === 'from' ? 'route.from' : 'route.to')}: {t('route.tapMap')}</span>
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
                    {cardShown && <RouteCard {...body} cardRef={card} onBack={onClose}/>}
                    <BottomSheet open={open && !picking && !covered} onClose={onClose} title={t('route.title')} size="resizable" memory="route" footer={go} onBox={onSheetBox}
                                 small={goable && computed?.result.ok ? {
                                     text: routeSummary(computed.result, computed.depart, t), note: smallNote({departs: computed.why, depart: computed.depart, closed}, new Date(), t),
                                     action: <Button data-testid="go" className="shrink-0" onClick={onGo}>{t('follow.go')}</Button>,
                                 } : undefined} shrink={plan}>
                        {/* the answer first: under the switches it would be below the edge of the sheet */}
                        <RouteSteps {...body}>
                            <RouteSwitches {...body}/>
                            <RouteTimes {...body}/>
                        </RouteSteps>
                    </BottomSheet>
                </>
            )}
        </>
    );
}

import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import maplibregl from 'maplibre-gl'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import {padTop, safeAreaTop} from '../ui/safeArea'
import {tileUrl, type Manifest} from '../map/manifest'
import {setPins, setRoute, stepColor} from '../map/routeLayer'
import type {RouteOk} from '../route/follow'
import {liftsCloseFlag, loadRoutes, route, type LatLon, type Mode, type RouteGraph, type RouteResult, type Step} from '../route/graph'
import type {SharedLink} from '../route/share'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const CLOSE_KEY = 'skimap-lifts-close'
const DEFAULT_CLOSE = '16:00'
const MODES: {mode: Mode; key: StringKey}[] = [
    {mode: 'fastest', key: 'route.fastest'}, {mode: 'blue', key: 'route.blue'}, {mode: 'red', key: 'route.red'},
]
const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';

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
    return s.kind === 'lift' ? (s.name ?? t('route.lift'))
        : s.kind === 'walk' ? t('route.walk')
        : s.name ?? (s.runGrade === 0 || s.runGrade === 1 || s.runGrade === 2 ? t(`route.unnamed${s.runGrade}`) : t('route.ski'));
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

function readClose(): string {
    try {
        const v = localStorage.getItem(CLOSE_KEY);
        return v && /^\d{2}:\d{2}$/.test(v) ? v : DEFAULT_CLOSE;
    } catch { return DEFAULT_CLOSE; }
}

/** What to draw on the map: the computed route, but while following a re-route with no way keeps the last good one. */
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
    /** Lifts-close time, "HH:MM". */
    close: string;
    result: RouteResult | null;
    /** When the route was computed: board times and arrival count from here. */
    depart: Date;
    /** Indices of steps whose lift is boarded after closing. */
    closed: number[];
    noLocation: boolean;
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
    /** Start following the route. Absent while already following. */
    onGo?: () => void;
}

const SELECT = 'flex-1 min-w-0 min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[15px] text-left truncate cursor-pointer';

/** The contents of the route sheet, below its title. */
export function RouteBody(p: RouteBodyProps & {onWithoutLifts?: () => void; onShowFastest?: () => void}) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const point = (at: LatLon | null) => at ? `${at[0].toFixed(4)}, ${at[1].toFixed(4)}` : t('route.tapMap');
    const fromText = p.from.kind === 'location' ? t('route.myLocation') : point(p.from.at);
    const r = p.result;
    const stepLabel = (s: Step) => stepName(s, t);
    const noRoute = p.mode === 'blue' ? 'route.noneBlue' : p.mode === 'red' ? 'route.noneRed' : 'route.none';
    const failure = r && !r.ok ? ({
        'start-off-network': 'route.startOff', 'end-off-network': 'route.endOff', 'no-route': noRoute,
    } as const)[r.reason] : null;
    return (
        <>
            <div className="flex flex-col gap-2 mt-3">
                <div className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t('route.from')}</span>
                    <button type="button" className={SELECT} onClick={() => p.onPick('from')}>{fromText}</button>
                    <button type="button" className={QUIET + ' !px-0 w-11 h-11 !rounded-full shrink-0 grid place-items-center'} aria-label={t('route.myLocation')}
                            title={t('route.myLocation')} aria-pressed={p.from.kind === 'location'} onClick={p.onLocation}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>
                        </svg>
                    </button>
                </div>
                <div className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t('route.to')}</span>
                    <button type="button" className={SELECT} onClick={() => p.onPick('to')}>{point(p.to)}</button>
                    <span className="w-11 shrink-0" aria-hidden="true"/>
                </div>
            </div>
            {p.noLocation && <p role="alert" className="m-0 mt-2 text-sm text-[#b3261e]">{t('route.noLocation')}</p>}

            <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={t('route.title')}>
                {MODES.map(({mode, key}) => (
                    <button key={mode} type="button" aria-pressed={p.mode === mode} onClick={() => p.onMode(mode)}
                            className={(p.mode === mode ? BUTTON : QUIET) + ' !px-3'}>{t(key)}</button>
                ))}
                <button type="button" aria-pressed={p.noLifts} onClick={() => p.onNoLifts(!p.noLifts)}
                        className={(p.noLifts ? BUTTON : QUIET) + ' !px-3'}>{t('route.nolifts')}</button>
            </div>
            <label className="flex items-center justify-between gap-3 mt-3 text-[15px]">
                <span>{t('route.close')}</span>
                <input type="time" value={p.close} onChange={e => e.target.value && p.onClose(e.target.value)}
                       className="min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[16px]"/>
            </label>

            {p.loading && !r && <p className="m-0 mt-3 text-sm text-[#4a5263]" role="status">…</p>}
            {p.loadFailed && <p role="alert" className="m-0 mt-3 text-sm text-[#b3261e]">{t('route.loadFailed')}</p>}
            {failure && (
                <div className="mt-3 flex flex-col gap-2">
                    <p role="alert" className="m-0 text-[15px]">{t(failure)}</p>
                    {failure === noRoute && p.mode !== 'fastest' && (
                        <button type="button" className={QUIET} onClick={p.onShowFastest}>{t('route.showFastest')}</button>
                    )}
                </div>
            )}
            {r && r.ok && (
                <div className="mt-3">
                    {p.onGo && <button type="button" onClick={p.onGo} data-testid="go"
                                       className={BUTTON + ' w-full !min-h-12 text-[18px] mb-3'}>{t('follow.go')}</button>}
                    <p className="m-0 text-[17px] font-bold">
                        {format(t(r.lifts === 1 ? 'route.summaryOne' : 'route.summary'), {
                            min: minutes(r.total), lifts: r.lifts, time: hhmm(new Date(p.depart.getTime() + r.total * 1000)),
                        })}
                    </p>
                    {r.steepest !== null && (
                        <p className="m-0 text-sm text-[#4a5263]">
                            {format(t('route.steepest'), {n: `${r.steepestEst ? '≈' : ''}${Math.round(r.steepest)}`})}
                        </p>
                    )}
                    <ol className="list-none m-0 mt-2 p-0 flex flex-col gap-1">
                        {r.steps.map((s, i) => {
                            const board = s.kind === 'lift'
                                ? format(t('route.board'), {time: hhmm(new Date(p.depart.getTime() + s.startOffset * 1000))}) : null;
                            const flagged = p.closed.includes(i);
                            return (
                                <li key={i} className="flex items-center gap-3 min-h-11 text-[15px]">
                                    <span aria-hidden="true" className="w-1.5 self-stretch rounded shrink-0"
                                          style={{background: s.kind === 'ski' ? stepColor(s) : s.kind === 'lift' ? '#141a26' : '#c9cfda'}}/>
                                    <span className="flex-1 min-w-0">
                                        <span className="block break-words line-clamp-2" title={stepLabel(s)}>{stepLabel(s)}</span>
                                        {(board || (s.kind === 'ski' && s.grade !== null)) && (
                                            <span className="block text-sm text-[#4a5263]">
                                                {board}
                                                {s.kind === 'ski' && s.grade !== null && `${s.est ? '≈' : ''}${Math.round(s.grade)}%`}
                                                {flagged && <b className="ml-2 text-[#b3261e]">{t('route.closed')}</b>}
                                            </span>
                                        )}
                                    </span>
                                    <span className="tabular-nums shrink-0">{format(t('route.minutes'), {n: minutes(s.time)})}</span>
                                </li>
                            );
                        })}
                    </ol>
                    {r.steps.some(s => s.est) && <p className="m-0 mt-2 text-sm text-[#4a5263]">{t('route.estimated')}</p>}
                    {p.closed.length > 0 && !p.noLifts && (
                        <button type="button" className={QUIET + ' mt-2 w-full'} onClick={p.onWithoutLifts}>{t('route.withoutLifts')}</button>
                    )}
                    {(p.onShareRoute || p.onShareArrival || p.onSendToGroup) && (
                        <div className="flex flex-wrap gap-2 mt-3">
                            {p.onShareRoute && <button type="button" className={QUIET + ' flex-1'} onClick={p.onShareRoute}>{t('route.share')}</button>}
                            {p.onShareArrival && <button type="button" className={QUIET + ' flex-1'} onClick={p.onShareArrival}>{t('route.shareArrival')}</button>}
                            {p.onSendToGroup && <button type="button" className={QUIET + ' flex-1'} onClick={p.onSendToGroup}>{t('meet.send')}</button>}
                        </div>
                    )}
                </div>
            )}
        </>
    );
}

export interface RouteSheetProps {
    map: maplibregl.Map | null;
    manifest: Manifest;
    open: boolean;
    /** Another sheet is on top: the route stays planned and drawn, but no panel shows and the back button is not held. */
    covered: boolean;
    onClose: () => void;
    initial?: {from?: LatLon; to?: LatLon; mode?: Mode; noLifts?: boolean};
    /** Which point the next map tap sets (held by SkiMap, which gives it to the map). */
    picking: Which | null;
    onPicking: (which: Which | null) => void;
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
    onComputed: (r: {route: RouteOk; to: LatLon} | null, settled: boolean) => void;
    /** Send the destination to the group as the meeting point (absent: no group to tell). */
    onSendToGroup?: (m: {at: LatLon; mode: Mode; noLifts: boolean}) => void;
}

function locate(): Promise<LatLon> {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) { reject(new Error('no geolocation')); return; }
        navigator.geolocation.getCurrentPosition(
            pos => resolve([pos.coords.latitude, pos.coords.longitude]), reject,
            {enableHighAccuracy: true, timeout: 15000, maximumAge: 5000},
        );
    });
}

/** Plans a way over lifts and recorded descents between two points and draws it on the map. */
export default function RouteSheet({map, manifest, open, covered, onClose, initial, picking, onPicking, picked, onShare, following, onGo, fixAt, onComputed, onSendToGroup}: RouteSheetProps) {
    const {t, lang} = useLang();
    useBackClose(open && !covered, onClose);
    const [graph, setGraph] = useState<RouteGraph | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [from, setFrom] = useState<FromPoint>(() => initial?.from ? {kind: 'map', at: initial.from} : {kind: 'location', at: null});
    const [to, setTo] = useState<LatLon | null>(initial?.to ?? null);
    const [mode, setMode] = useState<Mode>(initial?.mode ?? 'fastest');
    const [noLifts, setNoLifts] = useState(initial?.noLifts ?? false);
    const [close, setCloseState] = useState(readClose);
    const [noLocation, setNoLocation] = useState(false);
    const [computed, setComputed] = useState<{result: RouteResult; depart: Date} | null>(null);

    const setClose = (v: string) => {
        setCloseState(v);
        try { localStorage.setItem(CLOSE_KEY, v); } catch { /* private mode */ }
    };

    // The router's data loads when the sheet first opens.
    useEffect(() => {
        if (!open || graph || !manifest.routes) return;
        let stale = false;
        setLoadFailed(false);
        loadRoutes(tileUrl(manifest, 'routes')).then(g => { if (!stale) setGraph(g); }, () => { if (!stale) setLoadFailed(true); });
        return () => { stale = true; };
    }, [open, graph, manifest]);

    // "My location" asks for a position. Only the newest request counts, and a late failure leaves a
    // start the person tapped meanwhile alone.
    const fromKind = useRef(from.kind);
    fromKind.current = from.kind;
    const hadFix = useRef(false);
    hadFix.current = from.kind === 'location' && from.at !== null;
    const request = useRef(0);
    const refreshLocation = useCallback(() => {
        const mine = ++request.current;
        setNoLocation(false);
        locate().then(at => { if (mine === request.current) setFrom(f => afterLocate(f, at)); }).catch(() => {
            if (mine !== request.current) return;
            if (fromKind.current === 'location' && !hadFix.current) setNoLocation(true);
            setFrom(f => afterLocate(f, null));
        });
    }, []);
    const useLocation = useCallback(() => {
        setFrom({kind: 'location', at: null});
        refreshLocation();
    }, [refreshLocation]);
    // Every time the sheet opens with My location, ask again: skiers move.
    // While following, the follow layer is the source of the position.
    const followingRef = useRef(following);
    followingRef.current = following;
    useEffect(() => {
        if (open && fromKind.current === 'location' && !followingRef.current) refreshLocation();
    }, [open, refreshLocation]);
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
        setComputed({result: route(graph, from.at, to, mode, {noLifts}), depart: new Date()});
    }, [open, graph, from.at, to, mode, noLifts]);

    const toRef = useRef(to);
    toRef.current = to;
    const reported = useRef(onComputed);
    reported.current = onComputed;
    useEffect(() => {
        reported.current(computed && computed.result.ok && toRef.current ? {route: computed.result, to: toRef.current} : null, computed !== null);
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
        setRoute(map, routeToDraw(open, computed, following, lastOk.current));
        const pins: {at: LatLon; label: string | null}[] = [];
        if (open && from.at) pins.push({at: from.at, label: 'A'});
        if (open && to) pins.push({at: to, label: 'B'});
        setPins(map, pins);
    }, [map, open, computed, following, from.at, to]);
    useEffect(draw, [draw]);
    // A style change (language, layer) can drop the layers; put them back.
    useEffect(() => {
        if (!map || !open) return;
        const again = () => { if (!map.getSource('route')) draw(); };
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, open, draw]);

    // Show the whole route above the sheet.
    useEffect(() => {
        if (!map || !open || !computed || !computed.result.ok || followingRef.current) return;
        const b = new maplibregl.LngLatBounds();
        for (const s of computed.result.steps) for (const c of s.coords) b.extend(c);
        const phone = window.innerWidth < 640;
        map.fitBounds(b, {
            padding: {top: padTop(phone ? 160 : 90, safeAreaTop()), left: 40, right: phone ? 40 : 420, bottom: phone ? Math.round(window.innerHeight * 0.6) + 20 : 60},
            maxZoom: 16, duration: 600,
        });
    }, [map, open, computed]);

    const shareRoute = from.at && to ? () => onShare({kind: 'route', from: from.at!, to, mode, noLifts}) : undefined;
    const shareArrival = to && computed && computed.result.ok ? () => {
        const r = computed.result;
        if (!r.ok) return;
        onShare({kind: 'pin', at: to, label: t('share.pinDefault'), time: hhmm(new Date(computed.depart.getTime() + r.total * 1000))});
    } : undefined;

    const sendToGroup = onSendToGroup && to && computed && computed.result.ok ? () => onSendToGroup({at: to, mode, noLifts}) : undefined;

    useEffect(() => { if (!open) { onPicking(null); } }, [open, onPicking]);

    return (
        <>
            {open && !covered && picking && (
                <div role="status" className="absolute z-[1100] left-2 right-2 bottom-4 sm:left-auto sm:right-2 sm:w-[380px] flex items-center gap-3 rounded-2xl bg-white p-2 pl-4 shadow-lg">
                    <span className="flex-1 text-[15px] font-semibold">{t(picking === 'from' ? 'route.from' : 'route.to')}: {t('route.tapMap')}</span>
                    <button type="button" className={QUIET} onClick={() => onPicking(null)}>{t('route.cancel')}</button>
                </div>
            )}
            <BottomSheet open={open && !picking && !covered} onClose={onClose} label={t('route.title')}>
                <h2 className="text-xl font-bold m-0 pr-12">{t('route.title')}</h2>
                <RouteBody
                    lang={lang} from={from} to={to} mode={mode} noLifts={noLifts} close={close}
                    result={computed?.result ?? null} depart={computed?.depart ?? new Date()} closed={closed}
                    noLocation={noLocation} loadFailed={loadFailed} loading={!graph && !loadFailed}
                    onPick={onPicking} onLocation={useLocation} onMode={setMode} onNoLifts={setNoLifts} onClose={setClose}
                    onShareRoute={shareRoute} onShareArrival={shareArrival} onSendToGroup={sendToGroup} onGo={following ? undefined : onGo}
                    onWithoutLifts={() => setNoLifts(true)} onShowFastest={() => setMode('fastest')}
                />
            </BottomSheet>
        </>
    );
}

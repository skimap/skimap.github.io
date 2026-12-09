import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import SkiAreaSelector from './SkiAreaSelector'
import InfoSheet from './InfoSheet'
import Legend, {useWide} from './Legend'
import SunPanel from './SunPanel'
import SunSheet from './SunSheet'
import MapView, {AREA_ZOOM, HASH_ZOOM_OFFSET, writeHash} from './MapView'
import DescentSheet from './DescentSheet'
import SegmentSheet from './SegmentSheet'
import LocateControl from './LocateControl'
import OfflineControl from './OfflineControl'
import OfflineChip from './OfflineChip'
import OfflineSheet from './OfflineSheet'
import RouteControl from './RouteControl'
import GroupControl, {useLive} from './GroupControl'
import GroupChip from './GroupChip'
import GroupSheet, {JoinCard} from './GroupSheet'
import LinkSheet from './LinkSheet'
import RouteSheet, {type Which} from './RouteSheet'
import FollowLayer from './FollowLayer'
import {useBackClose} from './useBackClose'
import PinCard, {initialFromLink} from './PinCard'
import MeetSetCard from './MeetSetCard'
import MeetBanner from './MeetBanner'
import {useMeet} from './useMeet'
import {useMeetMarker} from './useMeetMarker'
import {useSun} from './useSun'
import {cleanLabel, decideAutoGo, type PendingGo, type SheetReport, everyoneMin, meetRouteStart} from '../live/meetLogic'
import type {Meet} from '../live/client'
import {controlBox, controlButton} from './controls'
import {LayerId} from '../legend'
import {StringKey, useLang} from '../i18n'
import {clearShared, parseShared, shareLink, shareText, sharedUrl, type SharedLink} from '../route/share'
import {setMarker} from '../map/routeLayer'
import {hashFor, parseHash} from '../map/hash'
import {Manifest, tileUrl} from '../map/manifest'
import {LIVE_URL} from '../live/client'
import {parseInvite} from '../live/invite'
import type {PastedLink} from '../route/links'
import {loadSegmentStats, tiltArrow} from '../map/segments'
import type {LatLon, Mode} from '../route/graph'
import {NO_SHEETS, backTarget, closeSheet, isOpen, openSheet, routeCovered, startFollowing, stopFollowing, type SheetId, type Sheets} from './sheets'
import {updatedNotice} from '../offline/update'
import {positionFeed} from '../map/position'
import type {Fix, RouteOk} from '../route/follow'

interface SkiMapProps {
    skiAreas: Record<string, [number, number]>;
    manifest: Manifest;
}


function ShareControl({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('link.title')} aria-label={t('link.title')} data-testid="links">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
            </button>
        </div>
    );
}

function LangControl() {
    const {lang, setLang, t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={() => setLang(lang === 'hu' ? 'en' : 'hu')} className={controlButton + ' text-[13px] font-bold text-gray-700'}
                    title={t('lang.switch')} aria-label={t('lang.switch')} lang={lang === 'hu' ? 'en' : 'hu'}>
                {lang === 'hu' ? 'EN' : 'HU'}
            </button>
        </div>
    );
}

function InfoControl({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('about')} aria-label={t('about')}>
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
            </button>
        </div>
    );
}

const LAYER_STORAGE_KEY = 'skimap.layer';

function loadLayer(): LayerId {
    try {
        return localStorage.getItem(LAYER_STORAGE_KEY) === 'heat' ? 'heat' : 'piste';
    } catch {
        return 'piste';
    }
}

/** The pin card: a pin a friend shared (read-only) or one the person dropped (label and time to fill in). */
interface PinState { at: LatLon; label: string | null; time: string | null; mine: boolean }
interface RouteStart { key: string; initial?: {from?: LatLon; to?: LatLon; mode?: Mode; noLifts?: boolean} }
const PIN_ZOOM = 15;
/** The meeting point being named before it is sent to the group. */
interface MeetDraft { at: LatLon; label: string; mode: Mode; noLifts: boolean }

/** The route sheet's starting values from a shared route; a new `nonce` makes the sheet start afresh for a link opened again. */
function routeFromLink(route: NonNullable<RouteStart['initial']> & {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean}, nonce = ''): RouteStart {
    return {key: `link:${route.from}:${route.to}:${route.mode}:${route.noLifts}${nonce}`, initial: route};
}

export default function SkiMap({skiAreas, manifest}: SkiMapProps) {
    const {lang, t} = useLang();
    // A shared link in the address opens once. It is cleared here, before any sheet pushes its back-button
    // entry, so that closing a sheet cannot return to an address that still holds the link.
    // An invite link is read in the same step, before the address is cleaned.
    const [opening] = useState(() => {
        const link = initialFromLink(parseShared(window.location.search));
        const invite = LIVE_URL !== '' ? parseInvite(window.location.search) : null;
        clearShared();
        return {...link, invite};
    });
    const [pin, setPin] = useState<PinState | null>(() => opening.pin ? {...opening.pin, mine: false} : null);
    const [routeStart, setRouteStart] = useState<RouteStart>(() => opening.route ? routeFromLink(opening.route) : {key: 'default'});
    const [toast, setToast] = useState<StringKey | null>(null);
    const toastTimer = useRef<number>();
    const showToast = useCallback((k: StringKey) => {
        window.clearTimeout(toastTimer.current);
        setToast(k);
        toastTimer.current = window.setTimeout(() => setToast(null), 1800);
    }, []);
    useEffect(() => () => window.clearTimeout(toastTimer.current), []);
    useEffect(() => { if (updatedNotice) showToast('app.updated'); }, [showToast]);
    const [layer, setLayerState] = useState<LayerId>(() => parseHash(window.location.hash)?.layer ?? loadLayer());
    const setLayer = useCallback((l: LayerId) => {
        setLayerState(l);
        if (l !== 'piste') setSheets(s => closeSheet(closeSheet(s, 'descent'), 'segment'));
        if (l !== 'sun') setSheets(s => closeSheet(s, 'sun'));
        try { localStorage.setItem(LAYER_STORAGE_KEY, l); } catch { /* private mode */ }
    }, []);
    const activeLayer: LayerId = layer === 'sun' && manifest.sun ? 'sun' : layer === 'heat' && manifest.heat ? 'heat' : 'piste';
    const [map, setMap] = useState<maplibregl.Map | null>(null);
    const sun = useSun({manifest, map, active: activeLayer === 'sun'});
    const wide = useWide();
    const [panelHeight, setPanelHeight] = useState(0);
    const [selected, setSelected] = useState<number | null>(null);
    // Which sheet is on top, and whether a planned route waits underneath. `selected`, `segment` and `pin` are
    // the data of their sheets; they are cleared when their sheet is no longer the one on top.
    const [sheets, setSheets] = useState<Sheets>(() => {
        let s = NO_SHEETS;
        if (opening.route && manifest.routes) s = openSheet(s, 'route');
        if (opening.pin) s = openSheet(s, 'pin');
        if (opening.invite) s = openSheet(s, 'join');
        return s;
    });
    const show = useCallback((id: SheetId) => setSheets(s => openSheet(s, id)), []);
    const hide = useCallback((id: SheetId) => setSheets(s => closeSheet(s, id)), []);
    // Sun mode: the run card is the sun sheet. It opens with an edge and, closed any way, drops the edge.
    const {edge: sunEdge, selectEdge: selectSunEdge} = sun;
    const closeSun = useCallback(() => { hide('sun'); selectSunEdge(null); }, [hide, selectSunEdge]);
    useEffect(() => { if (sunEdge !== null) show('sun'); else hide('sun'); }, [sunEdge, show, hide]);
    // Another sheet opening over the card ends the run selection, so no highlight lingers without its card.
    const prevSheetTop = useRef(sheets.top);
    useEffect(() => {
        const was = prevSheetTop.current;
        prevSheetTop.current = sheets.top;
        if (was === 'sun' && sheets.top !== null && sheets.top !== 'sun') selectSunEdge(null);
    }, [sheets.top, selectSunEdge]);
    const sunPanelShown = activeLayer === 'sun' && sun.available && (sheets.top === null || sheets.top === 'sun');
    // The map's credits button sits above the panel so it stays reachable.
    useEffect(() => {
        const el = map?.getContainer().querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');
        if (!el || !sunPanelShown || panelHeight === 0) return;
        el.style.bottom = `${panelHeight + (wide ? 32 : 0)}px`;
        return () => { el.style.bottom = ''; };
    }, [map, sunPanelShown, panelHeight, wide]);
    const openOffline = useCallback(() => show('offline'), [show]);
    const closeOffline = useCallback(() => hide('offline'), [hide]);
    const openInfo = useCallback(() => show('info'), [show]);
    const closeInfo = useCallback(() => hide('info'), [hide]);
    const openLinks = useCallback(() => show('link'), [show]);
    const closeLinks = useCallback(() => hide('link'), [hide]);
    const openGroup = useCallback(() => show('group'), [show]);
    const closeGroup = useCallback(() => hide('group'), [hide]);
    const [picking, setPicking] = useState<Which | null>(null);
    const [picked, setPicked] = useState<{ which: Which; at: LatLon } | null>(null);
    const openRoute = useCallback(() => show('route'), [show]);
    const closeRoute = useCallback(() => hide('route'), [hide]);

    // Following a planned route: the route sheet reports its route, the follow layer asks for a new one from the
    // latest fix (`fixAt`), and the bar's height pads the map so the dot sits above it.
    const [planned, setPlanned] = useState<{route: RouteOk; to: LatLon} | null>(null);
    const [fixAt, setFixAt] = useState<LatLon | null>(null);
    const [barHeight, setBarHeight] = useState(0);
    const lastFix = useRef<Fix | null>(null);
    useEffect(() => positionFeed.subscribe(f => { lastFix.current = f; }), []);
    const go = useCallback(() => {
        // no position source: say so and stay on the plan (LocateControl shows the message)
        if (!navigator.geolocation) { positionFeed.fail('locate.unavailable'); return; }
        setFixAt(null);
        setSheets(s => startFollowing(s));
    }, []);
    const stopFollow = useCallback(() => { setFixAt(null); setSheets(s => stopFollowing(s)); }, []);
    const openFromBar = useCallback(() => show('route'), [show]);
    // Back: sheets close themselves first; with nothing on top it ends following, and never leaves the site.
    const following = sheets.follow;
    const barShown = following && sheets.top === null;
    useBackClose(barShown, useCallback(() => setSheets(s => backTarget(s) === 'stop-follow' ? stopFollowing(s) : s), []));
    const onPick = useCallback((at: LatLon) => {
        if (picking) setPicked({which: picking, at});
        setPicking(null);
    }, [picking]);
    const [segment, setSegment] = useState<string | null>(null);
    const [fall, setFall] = useState<{ c: [number, number]; fall: number } | null>(null);
    const closeDescent = useCallback(() => hide('descent'), [hide]);
    const closeSegment = useCallback(() => hide('segment'), [hide]);
    const selectDescent = useCallback((id: number | null) => { setSelected(id); if (id !== null) show('descent'); else hide('descent'); }, [show, hide]);
    const selectSegment = useCallback((id: string | null) => { setSegment(id); if (id !== null) show('segment'); else hide('segment'); }, [show, hide]);
    useEffect(() => {
        if (sheets.top !== 'descent') setSelected(null);
        if (sheets.top !== 'segment') setSegment(null);
        if (sheets.top !== 'pin') setPin(null);
        if (sheets.top !== 'route') setPicking(null);
        if (sheets.top !== 'meetSet') setMeetDraft(null);
    }, [sheets.top]);
    const arrow = useMemo(() => fall ? tiltArrow(fall.c, fall.fall) : null, [fall]);

    // A shared pin: fly to it once the map exists.
    useEffect(() => {
        if (map && opening.pin) map.flyTo({center: [opening.pin.at[1], opening.pin.at[0]], zoom: PIN_ZOOM});
    }, [map, opening]);

    // The pin's marker. A style change can drop it, and the style may still be loading: try again on styledata.
    useEffect(() => {
        if (!map) return;
        const draw = () => { try { setMarker(map, pin); } catch { /* style not ready: styledata comes */ } };
        const again = () => { if (pin && !map.getSource('marker')) draw(); };
        draw();
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, pin]);

    const [meetDraft, setMeetDraft] = useState<MeetDraft | null>(null);
    const [setting, setSetting] = useState(false);
    const settingRef = useRef(false);
    const openMeetSet = useCallback((at: LatLon, label: string, mode: Mode, noLifts: boolean) => {
        setMeetDraft({at, label, mode, noLifts});
        show('meetSet');
    }, [show]);
    const dropPin = useCallback((at: LatLon) => {
        setPin({at, label: null, time: null, mine: true});
        show('pin');
    }, [show]);
    const routeFromMe = useCallback(() => {
        if (!pin) return;
        setRouteStart({key: `pin:${pin.at}:${Date.now()}`, initial: {to: pin.at}});
        setPin(null); show('route');
    }, [pin, show]);
    const share = useCallback(async (link: SharedLink) => {
        const base = window.location.origin + window.location.pathname;
        const c = map?.getCenter();
        const hash = map && c ? hashFor(map.getZoom() + HASH_ZOOM_OFFSET, c.lat, c.lng, activeLayer) : window.location.hash;
        const r = await shareLink(sharedUrl(base, link, hash), shareText(link, k => t(k as StringKey)));
        if (r === 'copied') showToast('share.done');
    }, [map, activeLayer, t, showToast]);
    const currentHash = useCallback(() => {
        const c = map?.getCenter();
        return map && c ? hashFor(map.getZoom() + HASH_ZOOM_OFFSET, c.lat, c.lng, activeLayer) : window.location.hash;
    }, [map, activeLayer]);
    const live = useLive(map, opening.invite, currentHash, showToast, closeGroup);
    useMeetMarker(map, live.meet, openGroup);
    // "Route me there": plan to the meeting point; Go starts by itself once that plan is ready, unless a follow is
    // already running (it is then re-planned in place, and never started or stopped here).
    const progress = useRef<{timeLeft: number; at: number} | null>(null);
    useEffect(() => { if (!following) progress.current = null; }, [following]);
    const {banner, dismissBanner} = useMeet({live, manifest, following, followTo: planned?.to ?? null, progress});
    // One-shot, and tied to the sheet that "Route me there" opened: only that sheet's first settled result counts.
    const [pendingGo, setPendingGo] = useState<PendingGo | null>(null);
    const [report, setReport] = useState<SheetReport | null>(null);
    const routeToMeet = useCallback((meet: Meet) => {
        const start = meetRouteStart(meet, String(Date.now()));
        setRouteStart(start);
        setPlanned(null);
        setReport(null);
        show('route');
        setPendingGo(following ? null : {to: [meet.lat, meet.lon], key: start.key});
        dismissBanner();
    }, [following, show, dismissBanner]);
    useEffect(() => {
        if (!pendingGo || !report) return;
        const d = decideAutoGo(pendingGo, report);
        if (d.pending !== pendingGo) setPendingGo(d.pending);
        if (d.go) go();
    }, [pendingGo, report, go]);
    useEffect(() => { if (!sheets.route) setPendingGo(null); }, [sheets.route]);
    // The join card shows while an invite is waiting to be answered, and again each time one is asked for
    // (a second paste of the same invite changes nothing in `joining`).
    const joining = live.joining !== null;
    const joinAsked = live.joinAsked;
    useEffect(() => { if (joining) show('join'); else hide('join'); }, [joining, joinAsked, show, hide]);
    // Another sheet opened over the join card: it comes back once that sheet is gone.
    const prevTop = useRef(sheets.top);
    const joinCovered = useRef(false);
    useEffect(() => {
        const was = prevTop.current;
        prevTop.current = sheets.top;
        if (!joining || sheets.top === 'join') { joinCovered.current = false; return; }
        if (was === 'join') joinCovered.current = sheets.top !== null && sheets.top !== 'route';
        else if (joinCovered.current && (sheets.top === null || sheets.top === 'route')) { joinCovered.current = false; show('join'); }
    }, [sheets.top, joining, show]);

    const shareView = useCallback(async () => {
        if (!map) return;
        writeHash(map, activeLayer);
        const url = window.location.href.split('#')[0] + currentHash();
        hide('link');
        try {
            if (navigator.share && window.matchMedia('(pointer: coarse)').matches) await navigator.share({url});
            else { await navigator.clipboard.writeText(url); showToast('share.done'); }
        } catch { /* cancelled or not allowed: the address bar already shows the link */ }
    }, [map, activeLayer, currentHash, hide, showToast]);
    const applyPastedLink = useCallback((l: PastedLink) => {
        if (l.kind === 'invite') { live.startJoin(l.group); return; }
        if (l.kind === 'view') {
            const v = parseHash(l.hash);
            if (!map || !v) return;
            map.jumpTo({center: [v.center[1], v.center[0]], zoom: v.zoom - HASH_ZOOM_OFFSET});
            if (v.layer) setLayer(v.layer);
            return;
        }
        // The same handling as a link in the address at page load.
        const o = initialFromLink(l.link);
        if (o.pin) {
            setPin({...o.pin, mine: false});
            show('pin');
            map?.flyTo({center: [o.pin.at[1], o.pin.at[0]], zoom: PIN_ZOOM});
        } else if (o.route && manifest.routes) {
            setRouteStart(routeFromLink(o.route, `:${Date.now()}`));
            show('route');
        }
    }, [live.startJoin, map, manifest.routes, show, setLayer]);

    useEffect(() => {
        setFall(null);
        if (segment === null || !manifest.segstats) return;
        let stale = false;
        loadSegmentStats(tileUrl(manifest, 'segstats')).then(all => {
            const s = all[segment];
            if (!stale && s && s.fall !== null) setFall({c: s.c, fall: s.fall});
        }).catch(() => { /* no arrow without stats */ });
        return () => { stale = true; };
    }, [segment, manifest]);

    return (
        <div className="relative w-full h-full overflow-hidden">
            <InfoSheet open={isOpen(sheets, 'info')} onClose={closeInfo}/>

            <MapView manifest={manifest} skiAreas={skiAreas} layer={activeLayer} lang={lang} selected={selected}
                     segment={segment} arrow={arrow} sunFeatures={sun.features} sunEdge={sun.edge} onSunEdge={sun.selectEdge} picking={picking !== null} onPick={onPick} onDrop={dropPin} onMap={setMap} onDescent={selectDescent} onSegment={selectSegment} onLayer={setLayer}/>

            <Legend layer={activeLayer} onLayerChange={setLayer} hasHeat={!!manifest.heat} hasSun={!!manifest.sun} hasSurface={!!manifest.segments}
                    covered={sheets.top !== null} lift={barShown ? barHeight : sunPanelShown && !wide ? panelHeight + 8 : 0}/>

            {activeLayer === 'sun' && <SunPanel model={sun} covered={sheets.top !== null && sheets.top !== 'sun'} lang={lang} onHeight={setPanelHeight}/>}
            <SunSheet model={sun} open={isOpen(sheets, 'sun')} onClose={closeSun} lang={lang} lift={panelHeight > 0 ? panelHeight : undefined}/>

            <div data-testid="top-bar" className="absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-2 left-2 sm:left-auto z-[1000] flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
                <div className="w-full sm:flex-none sm:w-[300px]">
                    <SkiAreaSelector areas={skiAreas}
                                     onSelect={([lat, lon]) => map?.flyTo({center: [lon, lat], zoom: AREA_ZOOM})}/>
                </div>
                <div className={`flex flex-row items-center justify-end ${live.enabled ? 'gap-1.5 sm:gap-2' : 'gap-2'}`}>
                    <LocateControl map={map} want={following} bottomPadding={barShown ? barHeight : 0}/>
                    {manifest.routes && <RouteControl onClick={openRoute}/>}
                    {live.enabled && <GroupControl onClick={openGroup} active={live.sharing}/>}
                    <OfflineControl onClick={openOffline}/>
                    <ShareControl onClick={openLinks}/>
                    <LangControl/>
                    <InfoControl onClick={openInfo}/>
                </div>
            </div>

            <OfflineChip onClick={openOffline}/>
            {live.enabled && (live.status === 'sharing' || live.status === 'offline') &&
                <GroupChip status={live.status} count={live.count} noPosition={live.noPosition} onClick={openGroup}
                           meet={live.meet ? {min: everyoneMin(live.members, live.meet, live.elapsed)} : null}/>}
            {live.enabled && banner && live.meet && <MeetBanner banner={banner} onRoute={manifest.routes ? () => routeToMeet(live.meet!) : undefined} onDismiss={dismissBanner}/>}
            {live.enabled && <JoinCard open={isOpen(sheets, 'join')} name={live.joinName} onName={live.setJoinName}
                                       onJoin={live.join} onCancel={live.dismissJoin}/>}
            {live.enabled && <GroupSheet open={isOpen(sheets, 'group')} onClose={closeGroup} status={live.status}
                                         sessionName={live.name} members={live.members} me={live.me} noPosition={live.noPosition} elapsed={live.elapsed} onStart={live.start}
                                         onInvite={() => void live.sendInvite()} onStop={live.stop} onFly={live.fly} onPasteInvite={openLinks}
                                         meet={live.meet} onRouteMeetMe={manifest.routes && live.meet ? () => routeToMeet(live.meet!) : undefined}
                                         onClearMeet={() => void live.clearMeet().then(r => r !== 'ok' && showToast('live.offline'))}/>}
            <LinkSheet open={isOpen(sheets, 'link')} onClose={closeLinks} onShareView={() => void shareView()} onOpen={applyPastedLink}/>
            <OfflineSheet map={map} manifest={manifest} open={isOpen(sheets, 'offline')} onClose={closeOffline}/>
            {pin && <PinCard open={isOpen(sheets, 'pin')} editable={pin.mine} label={pin.label} time={pin.time} onClose={() => hide('pin')}
                             onLabel={v => setPin(p => p && {...p, label: v})} onTime={v => setPin(p => p && {...p, time: v || null})}
                             onRouteFromMe={routeFromMe}
                             onMeetHere={live.canMeet ? () => openMeetSet(pin.at, cleanLabel(pin.label), 'fastest', false) : undefined}
                             onShare={() => void share({kind: 'pin', at: pin.at, label: pin.label?.trim() || null, time: pin.time})}/>}
            {live.enabled && <MeetSetCard open={isOpen(sheets, 'meetSet')} label={meetDraft?.label ?? ''}
                                          onLabel={v => setMeetDraft(d => d && {...d, label: v})} onCancel={() => hide('meetSet')}
                                          busy={setting} onSet={() => {
                                              if (!meetDraft || settingRef.current) return;
                                              settingRef.current = true; setSetting(true);
                                              void live.setMeet({lat: meetDraft.at[0], lon: meetDraft.at[1], label: cleanLabel(meetDraft.label), mode: meetDraft.mode, noLifts: meetDraft.noLifts})
                                                  .then(r => r === 'ok' ? hide('meetSet') : showToast(r === 'busy' ? 'live.busy' : 'live.offline'))
                                                  .finally(() => { settingRef.current = false; setSetting(false); });
                                          }}/>}
            {toast && <span role="status" className={`absolute z-[1200] left-1/2 -translate-x-1/2 ${live.enabled ? 'top-[calc(192px+env(safe-area-inset-top))]' : 'top-[calc(116px+env(safe-area-inset-top))]'} sm:top-[calc(64px+env(safe-area-inset-top))] whitespace-nowrap rounded bg-gray-800 text-white text-[13px] px-2 py-1`}>{t(toast)}</span>}
            {manifest.routes && <RouteSheet key={routeStart.key} map={map} manifest={manifest} open={sheets.route} covered={routeCovered(sheets)} onClose={closeRoute}
                                           initial={routeStart.initial} picking={picking} onPicking={setPicking} picked={picked} onShare={share}
                                           following={following} onGo={go} fixAt={fixAt} onComputed={(r, settled) => { setPlanned(r); setReport({key: routeStart.key, settled, planned: r}); }}
                                           onSendToGroup={live.canMeet ? m => openMeetSet(m.at, '', m.mode, m.noLifts) : undefined}/>}
            {following && <FollowLayer route={planned?.route ?? null} to={planned?.to ?? null} showBar={barShown} lastFix={lastFix.current}
                                       onReroute={setFixAt} onOpen={openFromBar} onStop={stopFollow} onHeight={setBarHeight}
                                       onProgress={p => { progress.current = p; }}/>}
            <DescentSheet statsUrl={tileUrl(manifest, 'descents')} id={isOpen(sheets, 'descent') ? selected : null} onClose={closeDescent}/>
            {manifest.segstats && <SegmentSheet statsUrl={tileUrl(manifest, 'segstats')} id={isOpen(sheets, 'segment') ? segment : null} onClose={closeSegment}/>}
        </div>
    )
}

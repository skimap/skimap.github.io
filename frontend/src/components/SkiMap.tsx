import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'
import {flushSync} from 'react-dom'
import type maplibregl from 'maplibre-gl'
import SkiAreaSelector from './SkiAreaSelector'
import ContactSheet from './ContactSheet'
import HutSheet from './HutSheet'
import LiftSheet from './LiftSheet'
import HomeButton from './HomeButton'
import HomeRow from './HomeRow'
import HomeSheet from './HomeSheet'
import {useHomeMarker, useHomeWay} from './useHomeMarker'
import {setHome, useHome, type Home} from '../home/store'
import {nearHome, useLeave} from '../home/useLeave'
import {lowestWithout} from '../route/home'
import {liftFoot} from '../route/liftFoot'
import InfoSheet from './InfoSheet'
import {attributionBottom, SUN_RAISED_BELOW, attributionRight, barBottom, BOTTOM_BAR, legendLift, locatePadding, sunCardBottom} from './barLayout'
import Legend, {LayersSheet, useWide} from './Legend'
import SunPanel from './SunPanel'
import SunSheet from './SunSheet'
import MapView, {HASH_ZOOM_OFFSET, writeHash} from './MapView'
import DescentSheet from './DescentSheet'
import SegmentSheet from './SegmentSheet'
import EstimateSheet from './EstimateSheet'
import type {Estimate} from '../map/estimate'
import LocateControl from './LocateControl'
import OfflineChip, {offlineView, useOffline, type OfflineView} from './OfflineChip'
import OfflineSheet from './OfflineSheet'
import {useLive} from './useLive'
import {turned} from '../map/bearing'
import MapControls from './MapControls'
import CompassButton, {useBearing} from './CompassButton'
import Toolbar from './Toolbar'
import SearchRow from './SearchRow'
import AccountButton from './AccountButton'
import BottomBar from './BottomBar'
import {useAnchorRect} from '../ui/useAnchorRect'
import {chromeLayout, statusBelowCompass, friendsPress, sideBySide, topBarGrid, topBarStyle} from './chromeLayout'
import {useViewportWidth} from './useViewportWidth'
import {useKeepInView} from './useKeepInView'
import type {SheetBox} from '../map/keepInView'
import MoreSheet, {moreRows, offlineRowValue, type MoreRowId} from './MoreSheet'
import StatusLine, {InviteChip, pickStatus, ResortChip, SpokenLine, ToastText, type Toast, UpdateChip} from './StatusLine'
import Tour from './Tour'
import {markWelcomed, seenWelcome, shouldWelcome} from '../welcome'
import {savedAreas} from '../offline/runtime'
import {isOffline} from '../offline/status'
import {toastMs} from '../ui/toastTime'
import GroupChip from './GroupChip'
import {Button} from '../ui/Button'
import GroupSheet, {JoinCard} from './GroupSheet'
import {usePersonName} from '../day/person'
import LinkSheet from './LinkSheet'
import type {RoutePlaceActions} from './RouteHereButton'
import RouteSheet, {liftsStopped, type AddPlace, type PlannedRoute, type RouteInitial, type Which} from './RouteSheet'
import FollowLayer from './FollowLayer'
import {useGlide} from './useGlide'
import RouteBar, {ROUTE_BAR_PX, RouteBarFace} from './RouteBar'
import {useBackClose} from './useBackClose'
import PinCard, {initialFromLink} from './PinCard'
import MeetSetCard from './MeetSetCard'
import MeetBanner from './MeetBanner'
import SplitSheet from './SplitSheet'
import SplitPickSheet from './SplitPickSheet'
import {clock, SplitBar, SplitCard} from './SplitCard'
import {useSplit} from './useSplit'
import {useMeet} from './useMeet'
import {usePace} from '../day/pace'
import {useSuggestMeet} from './useSuggestMeet'
import type {Suggestion} from '../live/suggest'
import {hasRoutes} from '../route/areaRoutes'
import {useMeetMarker} from './useMeetMarker'
import {useSun} from './useSun'
import {cleanLabel, decideAutoGo, type PendingGo, type SheetReport, everyoneMin, meetRouteStart, clearedRouteStart} from '../live/meetLogic'
import type {Meet} from '../live/client'
import {LayerId} from '../legend'
import type {Lift} from '../map/lifts'
import {drawsNames, NAMES_STORAGE_KEY, NamesShown, storedNames} from '../map/names'
import {RECORDED_STORAGE_KEY, recordedValue, storedRecorded} from '../map/recorded'
import {format, StringKey, useLang} from '../i18n'
import {clearShared, parseShared, shareLink, shareText, sharedUrl, type SharedLink} from '../route/share'
import {setMarker} from '../map/routeLayer'
import {CrossIcon} from '../ui/icons'
import MapCross, {placeUnder} from './MapCross'
import {HUT_LABEL, HUTS_STORAGE_KEY, hutsValue, storedHuts, type Hut} from '../map/huts'
import {useHuts} from '../map/useHuts'
import {hashFor, isSameView, parseHash, resolveLayer, storedLayer} from '../map/hash'
import {Manifest, tileUrl} from '../map/manifest'
import {LIVE_URL} from '../live/client'
import {dayEnabled, type MyUpload} from '../day/client'
import {setToken, useDaySession} from '../day/auth'
import {reviewStep} from '../day/owner';
import {findDay, readDayLink} from '../day/dayLink';
import {takeShared} from '../day/shared';
import DaySheet from './DaySheet'
import {useTrackView} from './useTrackView'
import ShownDaySheet from './ShownDaySheet'
import {DAY_ASPECT, useDayPicture} from './useDayPicture'
import type {ShownDay} from '../day/dayPicture'
import {useDayStops} from '../day/stops'
import {dayLabel} from '../day/daysModel'
import {summarize} from '../day/summary'
import ShownDayChip from './ShownDayChip'
import ResortSheet from './ResortSheet'
import EmbedSheet from './EmbedSheet'
import MyAreasSheet from './MyAreasSheet'
import {useMyAreas} from './useMyAreas'
import {useStopMark} from './useStopMark'
import type {MyArea} from '../day/myAreas'
import {useCircles} from '../resort/circles'
import {useMissingPicture} from '../resort/useMissingPicture'
import {estimateOf, placeName} from '../resort/places'
import {pageArea} from '../resort/pageArea'
import {parseResortLink, resortUrl, type ResortRun} from '../resort/resorts'
import {fitOptions} from '../map/bearing'
import {AREA_ZOOM, fitPadding, useResort} from '../resort/useResort'
import SignInSheet from './SignInSheet'
import {cardHidden, useHiddenSet} from '../day/hidden'
import {visibleHighlight} from '../map/style'
import {CLOSED_STORAGE_KEY, closedValue, storedClosed} from '../map/closed'
import {flushSnow} from '../snow/snow'
import {useSegmentLines} from '../status/useSegmentLines'
import {useReportsAround, useStatus} from '../status/useStatus'
import {hiddenFile, type ReportKind, segmentTracks, trackFiles} from '../day/reportState'
import ReportSheet from './ReportSheet'
import ReportsSheet from './ReportsSheet'
import AccountSheet from './AccountSheet'
import AccountWindow, {ReportsDock, reportsTarget, type AccountTab} from './AccountWindow'
import {DESCENTS_FROM, DescentStats, loadDescentStats} from '../map/descents'
import {useZoomedTo} from '../map/useZoomedTo'
import {inviteProblem, parseInvite} from '../live/invite'
import type {PastedLink} from '../route/links'
import {lastWinter} from '../map/freshness'
import {loadSegmentStats, lowEdge} from '../map/segments'
import type {SunTap} from '../map/tapRun'
import {useSnowAhead} from '../snow/useSnowAhead'
import {useSunSnow} from '../snow/useSunSnow'
import {edgeAspect} from '../sun/strip'
import {NODE_SNAP_M, type LatLon, type Mode} from '../route/graph'
import {NO_SHEETS, backTarget, clearRoute, closeSheet, dropUnavailable, held, isOpen, leaveRoute, litDescent, openSheet, putAway, replaceTop, routeCovered, routeMinimised, routeOpen, settleRoute, startFollowing, stopFollowing, type SheetId, type Sheets} from './sheets'
import {subscribeOffer, updatedNotice, updateOffered, UpdateResult} from '../offline/update'
import {updateAppAndMap} from '../map/newBuild'
import {holdPage} from '../offline/openWork'
import {locate as locateMe, positionFeed} from '../map/position'
import type {Fix} from '../route/follow'

interface SkiMapProps {
    skiAreas: Record<string, [number, number]>;
    manifest: Manifest;
}


/** The day's card from 640 px: BottomSheet's width and the gap beside it. */
const DAY_CARD_WIDTH = 388
const LAYER_STORAGE_KEY = 'skimap.layer';

function loadLayer(): LayerId {
    try {
        return storedLayer(localStorage.getItem(LAYER_STORAGE_KEY));
    } catch {
        return 'piste';
    }
}

function loadNames(): NamesShown {
    try {
        return storedNames(localStorage.getItem(NAMES_STORAGE_KEY));
    } catch {
        return storedNames(null);
    }
}

function loadRecorded(): boolean {
    try {
        return storedRecorded(localStorage.getItem(RECORDED_STORAGE_KEY));
    } catch {
        return true;
    }
}

function loadFaint(): boolean {
    try {
        return storedClosed(localStorage.getItem(CLOSED_STORAGE_KEY));
    } catch {
        return true;
    }
}

const NO_LINES: string[] = [];

function loadHutsShown(): boolean {
    try {
        return storedHuts(localStorage.getItem(HUTS_STORAGE_KEY));
    } catch {
        return true;
    }
}

/** The pin card: a pin a friend shared (read-only) or one the person dropped (label and time to fill in). */
interface PinState { at: LatLon; label: string | null; time: string | null; mine: boolean }
interface RouteStart { key: string; initial?: RouteInitial }
const PIN_ZOOM = 15;
const PLACE_ZOOM = 13; // a small ski area fits the screen
/** The meeting point being named before it is sent to the group. */
interface MeetDraft { at: LatLon; label: string; mode: Mode; noLifts: boolean; suggestion?: Suggestion }

/** The route sheet's starting values from a shared route, shown as the friend saw it (their choice of the sun, not this
 *  phone's); a new `nonce` makes the sheet start afresh for a link opened again. */
function routeFromLink(route: RouteInitial, nonce = ''): RouteStart {
    return {key: `link:${route.from}:${route.to}:${route.mode}:${route.noLifts}:${!!route.sunny}${nonce}`, initial: {...route, sunny: !!route.sunny}};
}

const UPDATE_TEXT: Record<UpdateResult, StringKey> = {
    updating: 'app.updating', latest: 'app.latest', busy: 'app.updateBusy', offline: 'app.updateOffline',
};

export default function SkiMap({skiAreas, manifest}: SkiMapProps) {
    const {lang, t} = useLang();
    // A shared link in the address opens once. It is cleared here, before any sheet pushes its back-button
    // entry, so that closing a sheet cannot return to an address that still holds the link.
    // An invite link is read in the same step, before the address is cleaned.
    const [opening] = useState(() => {
        const welcome = shouldWelcome(seenWelcome(), window.location);
        const link = initialFromLink(parseShared(window.location.search));
        const invite = LIVE_URL !== '' ? parseInvite(window.location.search) : null;
        // The owner's upload notification opens "./?review=1": the reports, once we know this is the owner.
        const review = new URLSearchParams(window.location.search).get('review') === '1';
        const badInvite = inviteProblem(window.location.search, LIVE_URL !== '');
        // A "your day is on the map" notification opens "./?day=<id>" or "./?days=1"; a post opens "./?add=1".
        const day = readDayLink(window.location.search);
        const resort = parseResortLink(window.location.search);
        const there = resort && !parseHash(window.location.hash) ? pageArea(resort) : null;
        clearShared();
        return {...link, invite, review, badInvite, day, resort, there, welcome};
    });
    const [pin, setPin] = useState<PinState | null>(() => opening.pin ? {...opening.pin, mine: false} : null);
    const [routeStart, setRouteStart] = useState<RouteStart>(() => opening.route ? routeFromLink(opening.route) : {key: 'default'});
    const [toast, setToast] = useState<Toast | null>(null);
    const toastTimer = useRef<number>();
    const words = useRef(t);
    words.current = t;
    const showToast = useCallback((k: StringKey, vars?: Record<string, string | number>) => {
        window.clearTimeout(toastTimer.current);
        setToast({key: k, vars});
        // The name of a picked area gives way soon: the area's own button waits in the same place.
        toastTimer.current = window.setTimeout(() => setToast(null), k === 'area.showing' ? 1800 : toastMs(format(words.current(k), vars ?? {})));
    }, []);
    const explainOwnWeather = useCallback(() => showToast('sun.weather.own'), [showToast]);
    const closeToast = useCallback(() => { window.clearTimeout(toastTimer.current); setToast(null); }, []);
    useEffect(() => () => window.clearTimeout(toastTimer.current), []);
    useEffect(() => { if (updatedNotice) showToast('app.updated'); }, [showToast]);
    useEffect(() => { if (opening.badInvite) showToast('invite.invalid'); }, [opening, showToast]);
    const [layer, setLayerState] = useState<LayerId>(() => parseHash(window.location.hash)?.layer ?? loadLayer());
    const setLayer = useCallback((l: LayerId) => {
        setLayerState(l);
        if (l !== 'piste') setSheets(s => closeSheet(closeSheet(closeSheet(s, 'descent'), 'segment'), 'estimate'));
        if (l !== 'sun') setSheets(s => closeSheet(s, 'sun'));
        if (!drawsNames(l)) setSheets(s => closeSheet(s, 'lift'));
        try { localStorage.setItem(LAYER_STORAGE_KEY, l); } catch { /* private mode */ }
    }, []);
    const activeLayer: LayerId = resolveLayer(layer, manifest);
    const [names, setNamesState] = useState<NamesShown>(loadNames);
    const setNames = useCallback((n: NamesShown) => {
        setNamesState(n);
        if (!n.lifts) setSheets(s => closeSheet(s, 'lift'));
        try { localStorage.setItem(NAMES_STORAGE_KEY, JSON.stringify(n)); } catch { /* private mode */ }
    }, []);
    const [recordedOn, setRecordedOn] = useState(loadRecorded);
    // Offered only where there is something to switch between; a stored "off" must not empty an older build's map.
    const recorded = recordedOn || !manifest.segments || !manifest.europe;
    const setRecorded = useCallback((on: boolean) => {
        setRecordedOn(on);
        // A card about a line that is no longer drawn goes with it.
        setSheets(s => closeSheet(closeSheet(closeSheet(s, 'descent'), 'segment'), 'estimate'));
        try { localStorage.setItem(RECORDED_STORAGE_KEY, recordedValue(on)); } catch { /* private mode */ }
    }, []);
    const [map, setMap] = useState<maplibregl.Map | null>(null);
    const [hutsShown, setHutsShownState] = useState(loadHutsShown);
    const setHutsShown = useCallback((on: boolean) => {
        setHutsShownState(on);
        if (!on) setSheets(s => closeSheet(s, 'hut'));
        try { localStorage.setItem(HUTS_STORAGE_KEY, hutsValue(on)); } catch { /* private mode */ }
    }, []);
    const [faint, setFaintState] = useState(loadFaint);
    const setFaint = useCallback((on: boolean) => {
        setFaintState(on);
        try { localStorage.setItem(CLOSED_STORAGE_KEY, closedValue(on)); } catch { /* private mode */ }
    }, []);
    const huts = useHuts(map, manifest.huts ? tileUrl(manifest, 'huts') : undefined, hutsShown);
    const [hut, setHut] = useState<Hut | null>(null);
    // The tour: by itself on the first opening, once the map is there, and from the menu. Ended any way, it stays away.
    const [tour, setTour] = useState<'first' | 'menu' | null>(opening.welcome ? 'first' : null);
    const tourShown = tour !== null && map !== null;
    const endTour = useCallback(() => { setTour(null); markWelcomed(); }, []);
    useEffect(() => { holdPage('tour', tourShown); return () => holdPage('tour', false); }, [tourShown]);
    const sun = useSun({manifest, map, active: activeLayer === 'sun'});
    const wide = useWide();
    const viewportWidth = useViewportWidth();
    const together = sideBySide(wide, viewportWidth);
    const narrowLaptop = wide && !together;
    const narrowRef = useRef(narrowLaptop);
    narrowRef.current = narrowLaptop;
    const [panelHeight, setPanelHeight] = useState(0);
    const [selected, setSelected] = useState<number | null>(null);
    // Reported descents the owner hid; nothing is fetched while the day server is off.
    const descentsUrl = tileUrl(manifest, 'descents');
    const [allStats, setAllStats] = useState<DescentStats[] | null>(null);
    const runsShown = useZoomedTo(map, DESCENTS_FROM);
    useEffect(() => {
        if (!dayEnabled() || !runsShown) return; // the map comes first
        let live = true;
        loadDescentStats(descentsUrl).then(m => { if (live) setAllStats([...m.values()]); }).catch(() => {});
        return () => { live = false; };
    }, [descentsUrl, runsShown]);
    const {ids: hidden, segments: hiddenSegments, add: addHidden} = useHiddenSet(allStats, manifest.version, manifest.segments);
    const daySession = useDaySession();
    // What the report sheet is about, and which sheet the sign-in sheet returns to.
    const [reporting, setReporting] = useState<{kind: ReportKind; target: string} | null>(null);
    // 'link': a notification's day waits for the sign-in.
    const signInFor = useRef<'day' | 'report' | 'account' | 'link' | 'name'>('day');
    // Which tab the account window shows; the sheets state says only whether the window is open.
    const [accountTab, setAccountTab] = useState<AccountTab>('profile');
    // The Reports tab docked beside the map (laptop): transient, so opening the account again shows the full window.
    const [docked, setDocked] = useState(false);
    // Which sheet is on top, and whether a planned route waits underneath. `selected`, `segment` and `pin` are
    // the data of their sheets; they are cleared when their sheet is no longer held (on top or just under it).
    const [sheets, setSheets] = useState<Sheets>(() => {
        let s = NO_SHEETS;
        if (opening.route && hasRoutes(manifest)) s = openSheet(s, 'route');
        if (opening.pin) s = openSheet(s, 'pin');
        if (opening.invite) s = openSheet(s, 'join');
        return s;
    });
    // An app update reloads the page: never while something is open, nor over a kept route.
    const openWork = sheets.top !== null || sheets.route;
    useEffect(() => { holdPage('sheet', openWork); return () => holdPage('sheet', false); }, [openWork]);
    const show = useCallback((id: SheetId) => setSheets(s => openSheet(s, id, {wideNarrow: narrowRef.current})), []);
    const hide = useCallback((id: SheetId) => setSheets(s => closeSheet(s, id)), []);
    // A sheet that cannot be shown any more (the account sheet after sign-out) gives way to the one under it.
    useEffect(() => {
        setSheets(s => dropUnavailable(s, id => !(id === 'account' && !daySession.signedIn) && !(id === 'reports' && !daySession.owner)));
    }, [daySession.signedIn, daySession.owner]);
    // Sun mode: the run card is the sun sheet. It opens with an edge and, closed any way, drops the edge.
    const {edge: sunEdge, selectEdge: selectSunEdge} = sun;
    const closeSun = useCallback(() => { hide('sun'); selectSunEdge(null); }, [hide, selectSunEdge]);
    const [sunTap, setSunTap] = useState<SunTap | null>(null);
    const tapSun = useCallback((edge: number | null, tap?: SunTap) => { setSunTap(tap ?? null); selectSunEdge(edge); }, [selectSunEdge]);
    const sunSnow = useSunSnow({map, tap: dayEnabled() && sunEdge !== null ? sunTap : null, statsUrl: manifest.segstats && tileUrl(manifest, 'segstats'),
        aspect: sun.block && sunEdge !== null ? edgeAspect(sun.block, sunEdge) : null, recorded, hidden: hiddenSegments});
    useEffect(() => { if (sunEdge !== null) show('sun'); else hide('sun'); }, [sunEdge, show, hide]);
    // Another sheet opening over the card ends the run selection, so no highlight lingers without its card.
    const sunHeld = held(sheets, 'sun');
    const wasSunHeld = useRef(sunHeld);
    useEffect(() => {
        const was = wasSunHeld.current;
        wasSunHeld.current = sunHeld;
        if (was && !sunHeld) selectSunEdge(null);
    }, [sunHeld, selectSunEdge]);
    const sunPanelShown = activeLayer === 'sun' && sun.available && (sheets.top === null || sheets.top === 'sun');
    const openOffline = useCallback(() => show('offline'), [show]);
    const openLayers = useCallback(() => show('layers'), [show]);
    const closeLayers = useCallback(() => hide('layers'), [hide]);
    // The sun view's time slider lies under the sheet, so choosing it closes the sheet. The other views keep their key open.
    const pickLayer = useCallback((l: LayerId) => { setLayer(l); if (l === 'sun') closeLayers(); }, [setLayer, closeLayers]);
    const {recheckOwner} = daySession;
    const openMore = useCallback(() => { show('more'); recheckOwner(true); }, [show, recheckOwner]);
    // clearShared above already took ?review=1 off the address (keeping the hash) with history.replaceState.
    const reviewAsked = useRef(opening.review);
    useEffect(() => {
        if (!reviewAsked.current) return;
        const step = reviewStep({owner: daySession.owner, answered: daySession.ownerKnown || daySession.token === null});
        if (step === 'wait') return;
        reviewAsked.current = false; // not an owner (or signed out): the request is over, not pending for ever
        if (step === 'open') {
            const to = reportsTarget(wide);
            if (to.sheet === 'account') { setAccountTab(to.tab); setDocked(false); }
            show(to.sheet);
        }
        if (step === 'drop') showToast('review.ownerOnly');
    }, [daySession.owner, daySession.ownerKnown, daySession.token, wide, show, showToast]);
    const closeMore = useCallback(() => hide('more'), [hide]);
    const closeOffline = useCallback(() => hide('offline'), [hide]);
    const closeInfo = useCallback(() => hide('info'), [hide]);
    const groupButton = useRef<HTMLButtonElement>(null);
    const openLinks = useCallback(() => show('link'), [show]);
    const closeLinks = useCallback(() => hide('link'), [hide]);
    const closeContact = useCallback(() => hide('contact'), [hide]);
    const openGroup = useCallback(() => show('group'), [show]);
    const closeGroup = useCallback(() => hide('group'), [hide]);
    const [picking, setPicking] = useState<Which | null>(null);
    // Phone: how tall the route's top card is while it shows; the top bar sits below it.
    const [routeCardHeight, setRouteCardHeight] = useState(0);
    /** The point that the open route window still lacks: a tap on the map sets it. */
    const [wants, setWants] = useState<Which | null>(null);
    const [picked, setPicked] = useState<{ which: Which; at: LatLon } | null>(null);

    // Following a planned route: the route sheet reports its route, the follow layer asks for a new one from the
    // latest fix (`fix`), and the bar's height pads the map so the dot sits above it.
    const [planned, setPlanned] = useState<PlannedRoute | null>(null);
    // Closing the route sheet minimises a plan to a bar; with nothing planned there is nothing to keep.
    const plannedRef = useRef(planned);
    plannedRef.current = planned;
    const closeRoute = useCallback(() => setSheets(s => leaveRoute(s, plannedRef.current !== null)), []);
    const [fix, setFix] = useState<{at: LatLon; passed: number; until: number | null} | null>(null);
    const [barHeight, setBarHeight] = useState(0);
    const lastFix = useRef<Fix | null>(null);
    useEffect(() => positionFeed.subscribe(f => { lastFix.current = f; }), []);
    const go = useCallback(() => {
        // no position source: say so and stay on the plan (LocateControl shows the message)
        if (!navigator.geolocation) { positionFeed.fail('locate.unavailable'); return; }
        setFix(null);
        setSheets(s => startFollowing(s));
    }, []);
    const stopFollow = useCallback(() => { setFix(null); setSheets(s => stopFollowing(s)); }, []);
    /** The planner was opened over a map without ski areas: a pick in the search leads back to it. */
    const searchingForRoute = useRef(false);
    // At once: an iPhone shows its keyboard only when the field is focused during the tap itself.
    const searchForRoute = useCallback(() => {
        flushSync(closeRoute);
        document.querySelector<HTMLInputElement>('[role="search"] input')?.focus();
        searchingForRoute.current = true;
    }, [closeRoute]);
    const openFromBar = useCallback(() => show('route'), [show]);
    // Back: sheets close themselves first; with nothing on top it ends following, and never leaves the site.
    const following = sheets.follow;
    const followBarShown = following && sheets.top === null && !tourShown;
    // A kept route with no plan and nothing to show it (pushed out of the sheet memory) ends.
    useEffect(() => { setSheets(s => settleRoute(s, planned !== null)); }, [sheets, planned]);
    const underSearch = useRef<HTMLDivElement>(null);
    useGlide(underSearch);
    const statusBox = useRef<HTMLDivElement>(null);
    useGlide(statusBox, 'left');
    const minimised = routeMinimised(sheets) && planned !== null;
    useBackClose(followBarShown, useCallback(() => { setSheets(s => backTarget(s) === 'stop-follow' ? stopFollowing(s) : s); }, []));
    const [segment, setSegment] = useState<string | null>(null);
    // The descents of the track shown from the segment card; kept while a report sheet covers the card.
    const [highlight, setHighlight] = useState<number[]>([]);
    const visibleIds = useMemo(() => visibleHighlight(highlight, hidden), [highlight, hidden]);
    const [estimate, setEstimate] = useState<Estimate | null>(null);
    const [tilt, setTilt] = useState<ReturnType<typeof lowEdge> | null>(null);
    // Where each card's tap was: "Route here" leads there. One point per card, because a card opened over another
    // gives way to it again on Back.
    const [taps, setTaps] = useState<Partial<Record<SheetId, LatLon | null>>>({});
    const tapped = useCallback((id: 'segment' | 'descent' | 'estimate' | 'pin', at: LatLon | null) => setTaps(p => ({...p, [id]: at})), []);
    const closeDescent = useCallback(() => hide('descent'), [hide]);
    const closeSegment = useCallback(() => hide('segment'), [hide]);
    const reportOn = useCallback((kind: ReportKind) => (target: string) => { setReporting({kind, target}); show('report'); }, [show]);
    // Reports name whole tracks: from a descent, or from the list of tracks a segment is made of.
    const onReportTrack = useMemo(() => dayEnabled() ? reportOn('track') : undefined, [reportOn]);
    const tracksFor = useMemo(() => {
        if (!allStats) return undefined;
        const byId = new Map(allStats.map(s => [s.id, s] as const));
        return (ids: number[]) => segmentTracks(ids, byId);
    }, [allStats]);
    const lastWinterFor = useMemo(() => allStats ? (ids: number[]) => lastWinter(ids, allStats) : undefined, [allStats]);
    const selectDescent = useCallback((id: number | null, at: LatLon | null) => { setSelected(id); tapped('descent', at); if (id !== null) show('descent'); else hide('descent'); }, [show, hide, tapped]);
    const selectSegment = useCallback((id: string | null, at: LatLon | null) => { setSegment(id); tapped('segment', at); if (id !== null) show('segment'); else hide('segment'); }, [show, hide, tapped]);
    // A section hidden while its card is open: the card closes with it.
    useEffect(() => { if (cardHidden(segment, hiddenSegments)) selectSegment(null, null); }, [segment, hiddenSegments, selectSegment]);
    const selectEstimate = useCallback((e: Estimate | null, at: LatLon | null) => { setEstimate(e); tapped('estimate', at); if (e !== null) show('estimate'); else hide('estimate'); }, [show, hide, tapped]);
    const [lift, setLift] = useState<Lift | null>(null);
    const selectLift = useCallback((l: Lift | null) => { setLift(l); if (l) show('lift'); else hide('lift'); }, [show, hide]);
    const selectHut = useCallback((h: Hut | null) => { setHut(h); if (h) show('hut'); else hide('hut'); }, [show, hide]);
    useEffect(() => {
        if (!held(sheets, 'descent')) setSelected(null);
        if (!held(sheets, 'segment')) { setSegment(null); setHighlight(h => h.length ? [] : h); }
        if (!held(sheets, 'estimate')) setEstimate(null);
        if (!held(sheets, 'hut')) setHut(null);
        if (!held(sheets, 'lift')) setLift(null);
        if (!held(sheets, 'pin') && !sheets.route) setPin(null);
        if (!routeOpen(sheets, together)) setPicking(null);
        // Held, not on top: a run tapped beside the sheet opens over it, and without its draft the sheet that comes back takes no letters.
        if (!held(sheets, 'meetSet')) setMeetDraft(null);
    }, [sheets, together]);

    // The next tap on the map is the meeting point; any window that opens ends the wait.
    const [mapPick, setMapPick] = useState<'meet' | 'home' | null>(null);
    const meetPicking = mapPick !== null;
    const mark = useRef<HTMLDivElement>(null);
    // The page of a ski area: offered after a pick in the search or once the map is zoomed into it, or opened by its address.
    const {resort, offered: resortOffered, pick: pickResort, openSlug: openResort, flyToSpot, close: closeResortChip} = useResort({
        quiet: sheets.top !== null || sheets.route || meetPicking || tour !== null,
        map, url: manifest.resorts ? tileUrl(manifest, 'resorts') : undefined, areasUrl: manifest.areas ? tileUrl(manifest, 'areas') : undefined, wide, open: held(sheets, 'resort'),
        onOpen: useCallback(() => show('resort'), [show]), onUnknown: useCallback(() => showToast('resort.unknown'), [showToast]),
    });
    const reports = useStatus(resort, manifest.areas ? tileUrl(manifest, 'areas') : undefined);
    const liftReports = useReportsAround(lift, manifest.areas ? tileUrl(manifest, 'areas') : undefined, reports);
    const faintLines = faint && activeLayer === 'piste' ? reports.closed : NO_LINES;
    const segmentLines = useSegmentLines(map, segment);
    const {circles, others} = useCircles(skiAreas, manifest.resorts ? tileUrl(manifest, 'resorts') : undefined,
        manifest.areas ? tileUrl(manifest, 'areas') : undefined, map);
    const resortAsked = useRef(opening.resort);
    useEffect(() => {
        if (!map || !resortAsked.current) return;
        openResort(resortAsked.current, opening.there);
        resortAsked.current = null;
    }, [map, openResort, opening]);
    const missingPicture = useMissingPicture({map, resort, lang, toast: showToast, before: useCallback(() => { if (activeLayer !== 'piste') setLayer('piste'); }, [activeLayer, setLayer])});
    const showRun = (run: ResortRun) => {
        if (activeLayer !== 'piste') setLayer('piste');
        if (resort?.estimated) selectEstimate(estimateOf(run), [run.c[1], run.c[0]]);
        else if (!hiddenSegments.includes(run.at)) selectSegment(run.at, [run.c[1], run.c[0]]);
        flyToSpot(run.c);
    };
    /** A slope that nobody has recorded has no card: the map shows it, and the line at the top leads back to the page. */
    const showSpot = (c: [number, number]) => {
        if (activeLayer !== 'piste') setLayer('piste');
        hide('resort');
        flyToSpot(c, false);
    };
    const showLift = ({line, name, at}: {line: string; name: string; at: [number, number]}) => {
        if (activeLayer !== 'piste') setLayer('piste');
        selectLift({id: line, name, at: [at[1], at[0]]});
        flyToSpot(at);
    };

    // All the ski areas of the person's own days, over the map ("Síterepeim").
    const [areaDays, setAreaDays] = useState<MyUpload[] | null>(null);
    const areasHeld = held(sheets, 'areas');
    const ownAreas = useMyAreas({map, uploads: areaDays, open: areasHeld, wide, lang, toast: showToast});
    // The overview is about the dots: the map stands back and the legend leaves, until the map is zoomed in.
    const areasOverview = ownAreas.overview;
    const openAreas = useCallback((days: MyUpload[]) => { setAreaDays(days); setDocked(false); show('areas'); }, [show]);
    useEffect(() => { if (!areasHeld) setAreaDays(null); }, [areasHeld]);
    const showArea = (a: MyArea) => {
        if (!map || !a.at) return;
        ownAreas.leave();
        hide('day'); // closing the card now leaves the person at the area, not under the list they came from
        hide('account');
        pickResort({name: a.name, at: a.at});
        map.flyTo({center: [a.at[1], a.at[0]], zoom: AREA_ZOOM, offset: wide ? [0, 0] : [0, -Math.round(map.getContainer().clientHeight * 0.2)]});
    };

    // A shared pin: fly to it once the map exists.
    useEffect(() => {
        if (map && opening.pin) map.flyTo({center: [opening.pin.at[1], opening.pin.at[0]], zoom: PIN_ZOOM});
    }, [map, opening]);

    const [meetDraft, setMeetDraft] = useState<MeetDraft | null>(null);
    // The pin's marker, or the place chosen for the meeting. A style change can drop it, and the style may still be loading: try again on styledata.
    const marked = useMemo(() => pin ?? (meetDraft && {at: meetDraft.at, label: null}) ?? (hut && {at: hut.at, label: null}), [pin, meetDraft, hut]);
    useEffect(() => {
        if (!map) return;
        const draw = () => { try { setMarker(map, marked); } catch { /* style not ready: styledata comes */ } };
        const again = () => { if (marked && !map.getSource('marker')) draw(); };
        draw();
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, marked]);

    const [setting, setSetting] = useState(false);
    const settingRef = useRef(false);
    const openMeetSet = useCallback((at: LatLon, label: string, mode: Mode, noLifts: boolean) => {
        setMeetDraft({at, label, mode, noLifts});
        show('meetSet');
    }, [show]);
    const stopMeetPicking = useCallback(() => setMapPick(null), []);
    useBackClose(meetPicking, stopMeetPicking);
    useEffect(() => { if (sheets.top !== null && sheets.top !== 'route') setMapPick(null); }, [sheets.top]);
    const meetOnMap = useCallback(() => { hide('group'); setMapPick('meet'); }, [hide]);
    // Where they are staying: from a card, the map or the sheet of the way home.
    const stayAt = useCallback((at: LatLon, label: string | null, lift?: Lift) => {
        setHome({at, label: cleanLabel(label) || null, ...lift && {lift: {id: lift.id, name: lift.name}}});
        setSheets(s => (['home', 'pin', 'hut', 'lift', 'more'] as const).reduce<Sheets>(closeSheet, s));
        showToast('home.saved');
    }, [showToast]);
    const leaveHome = useCallback(() => { setHome(null); hide('home'); showToast('home.removed'); }, [hide, showToast]);
    const onPick = useCallback((at: LatLon) => {
        if (mapPick) { setMapPick(null); if (mapPick === 'home') stayAt(at, null); else openMeetSet(at, '', 'fastest', false); return; }
        const which = picking ?? wants;
        if (which) setPicked({which, at});
        // A tap beside every slope closes nothing: the route window ends that wait itself.
        if (which !== 'avoid') setPicking(null);
    }, [picking, wants, mapPick, openMeetSet, stayAt]);
    const dropPin = useCallback((at: LatLon) => {
        setPin({at, label: null, time: null, mine: true});
        tapped('pin', at);
        show('pin');
    }, [show, tapped]);
    // The tapped place of the card on top stays clear of that card.
    const tapAt = sheets.top === 'segment' || sheets.top === 'descent' || sheets.top === 'estimate' || sheets.top === 'pin' ? taps[sheets.top] ?? null
        : sheets.top === 'hut' ? hut?.at ?? null : sheets.top === 'lift' ? lift?.at ?? null : null;
    const [cardBox, setCardBox] = useState<SheetBox | null>(null);
    useKeepInView(map, tapAt, cardBox, {topInset: wide ? 72 : 120, off: following});
    const routeTo = useCallback((at: LatLon, lift?: Lift) => {
        setRouteStart({key: `pin:${at}:${Date.now()}`, initial: {to: at, lift}});
        show('route');
    }, [show]);
    const routeFromMe = useCallback(() => { if (pin) routeTo(pin.at); }, [pin, routeTo]);
    const routeHere = (id: 'segment' | 'descent' | 'estimate') => {
        const at = taps[id];
        return hasRoutes(manifest) && at ? () => routeTo(at) : undefined;
    };
    const snowOn = (id: 'segment' | 'estimate') => dayEnabled() ? {at: taps[id] ?? null} : undefined;
    useSnowAhead(map, dayEnabled() && resort !== null);
    // Answers about the snow that were given without signal.
    useEffect(() => {
        if (!dayEnabled()) return;
        const send = () => void flushSnow();
        send();
        window.addEventListener('online', send);
        return () => window.removeEventListener('online', send);
    }, []);
    // A route is planned: the cards then also offer their place as a stop, or as a place to keep away from.
    const [add, setAdd] = useState<AddPlace | null>(null);
    const wayTap = useRef<((i: number) => void) | null>(null);
    const onWay = useCallback((i: number) => wayTap.current?.(i), []);
    const placeOn = (id: 'segment' | 'descent' | 'estimate' | 'pin' | 'hut' | 'lift', say: Pick<AddPlace, 'kind' | 'name' | 'lift'>): RoutePlaceActions | undefined => {
        const at = id === 'hut' ? hut?.at : id === 'lift' ? lift?.at : taps[id];
        if (!sheets.route || !planned || !at) return undefined;
        const put = (what: AddPlace['what']) => () => { hide(id); setAdd({at, ...say, what}); show('route'); };
        return {onStop: put('stop'), onAvoid: id === 'hut' ? undefined : put('avoid')};
    };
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
    const myName = usePersonName(daySession.token, isOpen(sheets, 'group') || isOpen(sheets, 'join')) ?? null;
    const live = useLive(map, opening.invite, currentHash, showToast, closeGroup, myName);
    // Who took which way, once this person has chosen theirs: over the bar at the bottom, or alone where there is none.
    const splitShown = live.sharing && !!live.meet?.split && live.way !== null;
    const splitBar = splitShown && sheets.top === null && !following && !minimised && !tourShown && !meetPicking;
    const barShown = followBarShown || minimised || splitBar;
    useMeetMarker(map, live.meet, openGroup);
    // The Friends button toggles its window: pressed while open, it closes (once) instead of reopening.
    const toggleGroup = () => { if (friendsPress(sheets.top) === 'close') closeGroup(); else openGroup(); };
    const groupAnchor = useAnchorRect(groupButton, wide && sheets.top === 'group' && !live.sharing, wide);
    const mine = live.members.find(m => m.id === live.me);
    const meetHere = live.canMeet && mine && mine.lat !== null && mine.lon !== null
        ? () => openMeetSet([mine.lat!, mine.lon!], '', 'fastest', false) : undefined;
    // Where the windows live: the bottom bar shows on phones unless the route window is open.
    const chrome = chromeLayout({
        wide, top: sheets.top,
        route: routeOpen(sheets, together) ? 'open' : minimised ? 'min' : 'none',
        sharing: live.sharing,
        signInFor: signInFor.current === 'day' || signInFor.current === 'account' ? signInFor.current : null,
        viewportWidth,
        dock: docked && accountTab === 'reports' && daySession.owner && daySession.signedIn,
    });
    // The map's credits button sits above the sun panel and the phone bottom bar so it stays reachable.
    useEffect(() => {
        const el = map?.getContainer().querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');
        const bottom = attributionBottom({panelHeight: sunPanelShown && !(wide && viewportWidth < SUN_RAISED_BELOW) ? panelHeight : 0, wide, bottomBar: chrome.bottomBar, barShown, barHeight});
        const right = attributionRight(chrome.rightWidth);
        const panels = chrome.leftWidth + chrome.rightWidth;
        if (!el || (bottom === undefined && right === undefined && panels === 0)) return;
        if (bottom !== undefined) el.style.bottom = bottom;
        if (right !== undefined) el.style.right = right;
        if (panels > 0) el.style.maxWidth = `calc(100% - ${panels}px)`; // the credits wrap instead of lying on a side panel
        return () => { el.style.bottom = ''; el.style.right = ''; el.style.maxWidth = ''; };
    }, [map, sunPanelShown, panelHeight, wide, viewportWidth, chrome.bottomBar, chrome.leftWidth, chrome.rightWidth, barShown, barHeight]);
    // "Route me there": plan to the meeting point; Go starts by itself once that plan is ready, unless a follow is
    // already running (it is then re-planned in place, and never started or stopped here).
    const staying = useHome();
    const pace = usePace(daySession.token, sheets.route || following || !!live.meet || staying !== null, following);
    const progress = useRef<{timeLeft: number; at: number} | null>(null);
    useEffect(() => { if (!following) progress.current = null; }, [following]);
    // "Where shall we meet?": the answer is a place to set, with everybody and the place on the map above the card.
    const suggest = useSuggestMeet({
        live, manifest, pace, open: sheets.top === 'group', noLifts: () => liftsStopped(new Date()),
        onFound: (s, noLifts) => {
            setMeetDraft({at: s.at, label: cleanLabel(format(t(s.end === 'top' ? 'meet.top' : 'meet.bottom'), {lift: s.lift})), mode: 'fastest', noLifts, suggestion: s});
            show('meetSet');
            if (!map) return;
            const {clientWidth: w, clientHeight: h} = map.getContainer();
            const all: LatLon[] = [s.at, ...live.members.flatMap((m): LatLon[] => m.lat !== null && m.lon !== null && s.reach.some(r => r.id === m.id) ? [[m.lat, m.lon]] : [])];
            const lats = all.map(p => p[0]), lons = all.map(p => p[1]);
            map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], fitOptions(map, {padding: fitPadding(w, h, wide), maxZoom: PIN_ZOOM}));
        },
        onNone: failed => showToast(failed ? (isOffline() ? 'route.notSaved' : 'route.loadFailed') : 'meet.suggestNone'),
    });
    const {banner, dismissBanner, graph: meetGraph} = useMeet({live, manifest, following, followTo: planned?.to ?? null, progress, pace});
    // One-shot, and tied to the sheet that "Route me there" opened: only that sheet's first settled result counts.
    const [pendingGo, setPendingGo] = useState<PendingGo | null>(null);
    const [report, setReport] = useState<SheetReport | null>(null);
    const routeAndGo = useCallback((start: RouteStart, to: LatLon) => {
        setRouteStart(start);
        setPlanned(null);
        setReport(null);
        show('route');
        setPendingGo(following ? null : {to, key: start.key});
    }, [following, show]);
    const routeToMeet = useCallback((meet: Meet) => {
        routeAndGo(meetRouteStart(meet, String(Date.now())), [meet.lat, meet.lon]);
        dismissBanner();
    }, [routeAndGo, dismissBanner]);
    const endRoute = () => { setFix(null); setSheets(clearRoute); setRouteStart(clearedRouteStart(String(Date.now()))); };
    // "Split up and meet again"
    const split = useSplit({map, manifest, live, status: reports, wide, graph: meetGraph, top: sheets.top === 'split' ? 'find' : sheets.top === 'splitPick' ? 'pick' : null,
        onSent: () => setSheets(s => openSheet(closeSheet(closeSheet(s, 'split'), 'group'), 'splitPick')), onToast: showToast,
        onRoute: start => { hide('splitPick'); hide('group'); dismissBanner(); routeAndGo(start, start.initial.to); }});
    const splitHeld = held(sheets, 'split'), splitMeet = live.meet?.split ? live.meet : null;
    const {end: endSplit} = split;
    useEffect(() => { if (!splitHeld) endSplit(); }, [splitHeld, endSplit]);
    useEffect(() => { if (!splitMeet) hide('splitPick'); }, [splitMeet === null, hide]); // eslint-disable-line react-hooks/exhaustive-deps
    // Somebody else wants to split up: the question comes by itself where nothing is in its way. Otherwise the line at the top has it.
    useEffect(() => { if (banner?.kind === 'split' && live.way === null && sheets.top === null && !following && !tourShown) { show('splitPick'); dismissBanner(); } }, [banner]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (banner?.kind === 'split' && live.way !== null) dismissBanner(); }, [banner, live.way, dismissBanner]);
    const chooseWay = () => { dismissBanner(); show('splitPick'); };
    const endMeet = () => void live.clearMeet().then(r => r !== 'ok' && showToast('live.offline'));
    const splitCard = splitShown && split.news && live.meet && !tourShown ? <SplitCard place={live.meet.label || t('meet.untitled')} news={split.news} onOpen={openGroup} onDone={endMeet}
        onRoute={splitBar && hasRoutes(manifest) ? () => split.go(live.way!) : undefined}/> : undefined;
    useEffect(() => {
        if (!pendingGo || !report) return;
        const d = decideAutoGo(pendingGo, report);
        if (d.pending !== pendingGo) setPendingGo(d.pending);
        if (d.go) go();
    }, [pendingGo, report, go]);
    useEffect(() => { if (!sheets.route) setPendingGo(null); }, [sheets.route]);
    // The join card shows once when an invite arrives, and again each time one is asked for
    // (a second paste of the same invite changes nothing in `joining`).
    const joining = live.joining !== null;
    const joinAsked = live.joinAsked;
    useEffect(() => { if (joining) show('join'); else hide('join'); }, [joining, joinAsked, show, hide]);
    // A pending invite shows in the status line while another sheet covers the join card.
    const offline = useOffline();
    const [offlineAt, setOfflineAt] = useState<OfflineView>('saved');
    useEffect(() => {
        if (!map || !offline) return;
        const look = () => { const c = map.getCenter(); setOfflineAt(offlineView(savedAreas(), c.lat, c.lng, map.getZoom() + HASH_ZOOM_OFFSET)); };
        look();
        map.on('moveend', look);
        return () => { map.off('moveend', look); };
    }, [map, offline, sheets.top]);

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
    const {startJoin} = live;
    const applyPastedLink = useCallback((l: PastedLink) => {
        if (l.kind === 'invite') { startJoin(l.group); return; }
        if (l.kind === 'view') {
            const v = parseHash(l.hash);
            if (!map || !v) return;
            if (isSameView(v, currentHash(), activeLayer)) { showToast('link.alreadyHere'); return; }
            map.jumpTo({center: [v.center[1], v.center[0]], zoom: v.zoom - HASH_ZOOM_OFFSET});
            if (v.layer) setLayer(v.layer);
            return;
        }
        if (l.kind === 'resort') { hide('link'); openResort(l.slug); return; }
        // The same handling as a link in the address at page load.
        const o = initialFromLink(l.link);
        if (o.pin) {
            setPin({...o.pin, mine: false});
            tapped('pin', null);
            show('pin');
            map?.flyTo({center: [o.pin.at[1], o.pin.at[0]], zoom: PIN_ZOOM});
        } else if (o.route && hasRoutes(manifest)) {
            setRouteStart(routeFromLink(o.route, `:${Date.now()}`));
            show('route');
        }
    }, [startJoin, map, manifest, show, setLayer, currentHash, activeLayer, showToast, tapped, hide, openResort]);

    const takeUpdate = useCallback(() => { void updateAppAndMap().then(r => showToast(UPDATE_TEXT[r])); }, [showToast]);
    const onMoreRow = useCallback((id: MoreRowId) => {
        if (id === 'update') {
            hide('more');
            showToast('app.checking');
            takeUpdate();
            return;
        }
        if (id === 'tour') { setSheets(putAway); setTour('menu'); return; }
        const sheet: Record<Exclude<MoreRowId, 'language' | 'update' | 'tour'>, SheetId> = {home: 'home', offline: 'offline', link: 'link', contact: 'contact', about: 'info'};
        if (id !== 'language') show(sheet[id]);
    }, [show, hide, showToast, takeUpdate]);
    // The top-chrome buttons use the same sheets as the old More rows until the new windows take over.
    const openRoute = useCallback(() => show('route'), [show]);
    const needDaySignIn = useCallback(() => { signInFor.current = 'day'; show('signIn'); }, [show]);
    const needNameSignIn = useCallback(() => { signInFor.current = 'name'; show('signIn'); }, [show]);
    const openDay = useCallback(() => show('day'), [show]);
    // A day chosen from the tiles stays drawn on the map after its window closes; opening the days again clears it,
    // because a day being added is drawn on the same layer.
    const [trackOn, setTrackOn] = useState(false);
    // Where the shown day came from, so the chip can lead back there (Your days or Reports).
    const [shownFrom, setShownFrom] = useState<'days' | 'reports'>('days');
    /** The day being added is on the map: like a shown day, it needs the map to step back. */
    const [dayDrawn, setDayDrawn] = useState(false);
    /** The own day on the map: it has a card with its numbers. Null for a track from the reports. */
    const [shownDay, setShownDay] = useState<ShownDay | null>(null);
    const dayCard = shownDay !== null && held(sheets, 'shownDay');
    const track = useTrackView(trackOn, map, daySession.token, chrome.rightPanel === 'reports' ? chrome.rightWidth : dayCard && wide ? DAY_CARD_WIDTH : 0,
        dayCard ? () => ({aspect: DAY_ASPECT, bottom: wide ? 0 : document.querySelector('[data-testid="shown-day"]')?.closest('section')?.offsetHeight ?? 0}) : undefined);
    const dayNumbers = useMemo(() => track.parts && shownDay && track.showingId === shownDay.id ? summarize({parts: track.parts}, shownDay.resort) : null, [track.parts, track.showingId, shownDay]);
    const stops = useDayStops(shownDay?.id ?? null, daySession.token, manifest.areas ? tileUrl(manifest, 'areas') : undefined);
    /** The stop chosen on the day's card. */
    const [stopAt, setStopAt] = useState<LatLon | null>(null);
    useStopMark(map, dayCard ? stopAt : null);
    const dayPicture = useDayPicture({map, day: shownDay, parts: dayNumbers && track.parts, numbers: dayNumbers, open: dayCard, plain: activeLayer === 'piste', lang, toast: showToast,
        before: useCallback(() => { if (activeLayer !== 'piste') setLayer('piste'); }, [activeLayer, setLayer]), refit: track.refit});
    // The card goes with its track: cleared, signed out, or not loaded.
    useEffect(() => { if (!trackOn || !daySession.token || track.failedId) hide('shownDay'); }, [trackOn, daySession.token, track.failedId, hide]);
    const daysOpen = isOpen(sheets, 'day') || (isOpen(sheets, 'account') && accountTab === 'days');
    useEffect(() => { if (daysOpen) setTrackOn(false); }, [daysOpen]);
    useEffect(() => { if (track.failedId) showToast('day.showFailed'); }, [track.failedId, showToast]);
    const [shownLabel, setShownLabel] = useState('');
    // A notification's link named a day that is gone: said on the list until it is closed or a day is shown.
    const [linkGone, setLinkGone] = useState(false);
    const showDay = useCallback((day: ShownDay) => {
        setLinkGone(false);
        setShownDay(day);
        setShownFrom('days');
        setDocked(false);
        setTrackOn(true);
        void track.toggle(day.id);
        setSheets(s => openSheet(closeSheet(closeSheet(s, 'day'), 'account'), 'shownDay'));
    }, [track]);
    // A day named by the address is shown once, as from the list; signed out, after the sign-in.
    const dayAsked = useRef(opening.day);
    const [sharedFiles, setSharedFiles] = useState<File[] | null>(null);
    useEffect(() => {
        const ask = dayAsked.current;
        if (!ask || !dayEnabled()) return;
        if (ask.kind !== 'day') {
            dayAsked.current = null;
            show('day');
            if (ask.kind === 'add' && ask.shared) void takeShared().then(files => { if (files.length) setSharedFiles(files); else showToast('day.sharedNone'); });
            return;
        }
        const token = daySession.token;
        const signIn = () => { signInFor.current = 'link'; show('signIn'); };
        if (!token) { signIn(); return; }
        dayAsked.current = null;
        void findDay(ask.id, token).then(found => {
            if (found.kind === 'show') { showDay(found.day); return; }
            if (found.kind === 'signIn') { dayAsked.current = ask; setToken(null); return; }
            setLinkGone(found.kind === 'gone');
            show('day');
        });
    }, [daySession.token]); // eslint-disable-line react-hooks/exhaustive-deps
    // Show on a Reports row: the track goes on the shared view, and on a laptop the window docks beside the map so it
    // can be seen. The track outlives the window (it is not tied to the Reports panel). Showing the shown one hides it.
    const showReport = useCallback((id: string, label: string) => {
        if (track.showingId === id) { void track.toggle(id); return; }
        setShownLabel(label);
        setShownDay(null);
        setShownFrom('reports');
        setTrackOn(true);
        void track.toggle(id);
        if (wide) setDocked(true);
    }, [track, wide]);
    const showPlace = useCallback((at: LatLon, label: string) => {
        setPin({at, label, time: null, mine: false});
        tapped('pin', null);
        if (wide) setDocked(true);
        show('pin');
        map?.flyTo({center: [at[1], at[0]], zoom: PLACE_ZOOM});
    }, [map, show, tapped, wide]);
    const reportsTrack = {showingId: track.showingId, failedId: track.failedId, onShow: showReport, onStop: track.hide, onShowPlace: showPlace};
    // The chip's way back: Your days (the days tab, or the day sheet on a phone) or Reports (docked, or the sheet).
    const backToShown = useCallback(() => {
        if (shownFrom === 'days') {
            if (wide) { setAccountTab('days'); setDocked(false); show('account'); } else show('day');
        } else if (wide) { setAccountTab('reports'); setDocked(true); show('account'); } else show('reports');
    }, [shownFrom, wide, show]);
    const newVersion = useSyncExternalStore(subscribeOffer, updateOffered, () => false);
    const status = pickStatus({
        toast,
        meet: live.enabled && !!banner && !!live.meet,
        invite: live.enabled && joining && sheets.top !== 'join',
        update: newVersion && !openWork && !tourShown,
        group: live.enabled && (live.status === 'sharing' || live.status === 'offline'),
        day: track.showingId !== null && !dayCard,
        // the day's card names the resort already
        resort: !dayCard && resort !== null && !resortOffered && !held(sheets, 'resort'),
        zoomed: !dayCard && resort !== null && resortOffered,
        offline,
        unsaved: offlineAt === 'unsaved',
    });
    // When to leave for home: the button under the location button, its sheet, and a line on the cards of places.
    const homeOpen = isOpen(sheets, 'home');
    const onLift = sheets.top === 'lift' && lift ? lift : undefined, placeAt = onLift ? onLift.at : tapAt;
    const leave = useLeave({manifest, pace, status: reports, place: placeAt, open: homeOpen});
    const {home, me} = leave;
    const [homeInView, setHomeInView] = useState(false);
    useEffect(() => {
        if (!map || !home) return;
        const look = () => { const c = map.getCenter(); setHomeInView(nearHome(home, [c.lat, c.lng])); };
        look();
        map.on('moveend', look);
        return () => { map.off('moveend', look); };
    }, [map, home]);
    const mine4home = useMemo(() => me && nearHome(home, me) ? leave.answer(me, true) : null, [leave.answer, me, home]); // eslint-disable-line react-hooks/exhaustive-deps
    const homeButton = hasRoutes(manifest) && home && (me ? nearHome(home, me) : homeInView)
        ? <HomeButton answer={mine4home} onClick={() => { show('home'); if (!me) void leave.ask(); }}/> : undefined;
    const stranded = mine4home?.kind === 'noway' || (mine4home?.kind === 'way' && mine4home.state === 'late');
    const low = useMemo(() => homeOpen && stranded && leave.graph && me ? lowestWithout(leave.graph, me) : undefined, [homeOpen, stranded, leave.graph, me]);
    useHomeMarker(map, home?.at ?? null, useCallback(() => show('home'), [show]));
    const [homeWay, setHomeWay] = useState(false);
    useHomeWay(map, homeOpen && homeWay && !sheets.route && mine4home?.kind === 'way' ? mine4home.way : null, (w, h) => fitPadding(w, h, wide));
    const startHome = () => {
        if (mine4home?.kind !== 'way' || !home) return;
        const {way} = mine4home, to = way.walk > NODE_SNAP_M ? way.ends : home.at;
        hide('home');
        routeAndGo({key: `home:${Date.now()}`, initial: {to, sunny: false, keep: way.keys}}, to);
    };
    const startDown = () => {
        if (!low) return;
        hide('home');
        routeAndGo({key: `down:${Date.now()}`, initial: {to: low.at, noLifts: true, sunny: false}}, low.at);
    };
    /** The line on the card of a place. `label`: it can be a home, and that is what it is called. */
    const startAt = useMemo(() => onLift && leave.graph ? liftFoot(leave.graph, onLift, onLift.at) ?? placeAt : placeAt, [onLift, leave.graph, placeAt]);
    const homeRow = (label?: Home['label']) => hasRoutes(manifest) && startAt && placeAt && (home || label !== undefined)
        ? <HomeRow answer={nearHome(home, startAt) ? leave.answer(startAt) : null} onHere={label !== undefined ? () => stayAt(placeAt, label, onLift) : undefined} onRemove={leaveHome}/> : undefined;
    const openAccount = useCallback(() => {
        setAccountTab('profile');
        setDocked(false);
        if (!daySession.signedIn) { signInFor.current = 'account'; show('signIn'); return; }
        show('account');
        recheckOwner(true);
    }, [show, daySession.signedIn, recheckOwner]);
    const locate = <LocateControl map={map} want={following} bottomPadding={locatePadding({barShown, barHeight, panelHeight: sunPanelShown ? panelHeight : 0, bottomBar: chrome.bottomBar})}/>;
    const compass = <CompassButton map={map}/>;
    const mapTurned = useBearing(map, turned);

    useEffect(() => {
        setTilt(null);
        if (segment === null || !manifest.segstats) return;
        let stale = false;
        loadSegmentStats(tileUrl(manifest, 'segstats')).then(all => {
            const s = all[segment];
            if (!stale && s) setTilt(lowEdge(s));
        }).catch(() => { /* no band without stats */ });
        return () => { stale = true; };
    }, [segment, manifest]);

    return (
        <div className="relative w-full h-full overflow-hidden">
            <SpokenLine text={toast ? format(t(toast.key), toast.vars ?? {}) : ''}/>
            <InfoSheet open={isOpen(sheets, 'info')} onClose={closeInfo}/>

            <MapView manifest={manifest} start={opening.there ? {box: opening.there.box, wide} : undefined} circles={circles} otherAreas={others} layer={activeLayer} lang={lang} selected={litDescent(sheets, selected, hidden)}
                     segment={segment} estimate={estimate?.id ?? null} tilt={tilt} sunBlock={activeLayer === 'sun' ? sun.block : null} sunForecast={sun.forecast} sunSlot={sun.slot} sunEdge={sun.edge} hidden={hidden} hiddenSegments={hiddenSegments} highlight={visibleIds} dim={track.showingId !== null || dayDrawn || areasOverview} names={names} recorded={recorded} closed={faintLines} lift={lift?.id ?? null} onLift={selectLift} huts={huts} hutsShown={hutsShown} onHut={selectHut} onSunEdge={tapSun} onWay={onWay} picking={picking !== null || wants !== null || meetPicking} pickingRoute={!meetPicking} onPick={onPick} onDrop={dropPin} onMap={setMap} onDescent={selectDescent} onSegment={selectSegment} onEstimate={selectEstimate} onLayer={setLayer}/>

            <div className={areasOverview || meetPicking ? 'hidden' : 'contents'}>
            <Legend layer={activeLayer} onLayerChange={setLayer} hasHeat={!!manifest.heat} hasSun={!!(manifest.sun || manifest.suneu)} hasSurface={!!manifest.segments}
                    hasNames={!!manifest.europe} names={names} onNames={setNames} recorded={recorded} onRecorded={setRecorded}
                    hasHuts={!!manifest.huts} huts={hutsShown} onHuts={setHutsShown} faint={faint} onFaint={LIVE_URL ? setFaint : undefined}
                    onOpenLayers={openLayers} lift={legendLift({barShown, barHeight, panelHeight: sunPanelShown ? panelHeight : 0, wide, bottomBar: chrome.bottomBar})}
                    bottomBar={chrome.bottomBar} layersOffset={chrome.layersOffset} rightOffset={chrome.rightWidth}/>
            </div>

            {activeLayer === 'sun' && <SunPanel model={sun} covered={sheets.top !== null && sheets.top !== 'sun'} lang={lang} onHeight={setPanelHeight} onOwnWeather={explainOwnWeather} raised={chrome.bottomBar}/>}
            <SunSheet model={sun} open={isOpen(sheets, 'sun')} onClose={closeSun} lang={lang} snow={sunSnow} onOwnWeather={explainOwnWeather} lift={sunCardBottom({panelHeight, wide, viewportWidth, bottomBar: chrome.bottomBar})}/>

            <div data-testid="top-bar" style={topBarStyle({leftWidth: chrome.leftWidth, rightWidth: chrome.rightWidth, cardHeight: wide ? 0 : routeCardHeight, belowToolbar: wide && chrome.searchHidden})} className={`absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-2 left-2 z-[1000] flex flex-col gap-2 pointer-events-none ${topBarGrid(chrome.searchHidden && wide)}`}>
                {!chrome.searchHidden && <SearchRow account={!wide && dayEnabled() ? <AccountButton signedIn={daySession.signedIn} initial={null} size="phone" onClick={openAccount}/> : undefined}>
                    <SkiAreaSelector areas={skiAreas}
                                     euAreasUrl={manifest.areas ? tileUrl(manifest, 'areas') : undefined}
                                     onRoute={wide && hasRoutes(manifest) ? openRoute : undefined}
                                     recents
                                     onSelect={([lat, lon], name, id) => { pickResort({id, name, at: [lat, lon]}, true); showToast('area.showing', {resort: name}); if (searchingForRoute.current) show('route'); }}
                                     onLeave={() => { searchingForRoute.current = false; }}/>
                </SearchRow>}
                {/* Phones: the search field, then the status line beside a column of map controls. From 640 px a grid:
                    the search field and the map controls (a row, centred on the field) share the first line, the
                    status line goes under the field. */}
                <div ref={underSearch} className="flex items-start justify-between gap-2 sm:contents">
                    <div ref={statusBox} className={`contents sm:block sm:col-start-1 sm:col-span-2 sm:row-start-2 sm:min-w-0 ${statusBelowCompass(chrome, {viewportWidth, wide, turned: mapTurned || !!homeButton}) ? mapTurned && homeButton ? 'sm:mt-[104px]' : 'sm:mt-[52px]' : ''}`}>
                    <StatusLine item={status}>
                        {status?.kind === 'toast' && <ToastText text={format(t(status.key), status.vars ?? {})} onClose={closeToast}/>}
                        {status?.kind === 'meet' && live.meet && banner &&
                            <MeetBanner banner={banner} onRoute={hasRoutes(manifest) ? () => routeToMeet(live.meet!) : undefined} onChoose={hasRoutes(manifest) ? chooseWay : undefined} onDismiss={dismissBanner}/>}
                        {status?.kind === 'invite' && <InviteChip label={t('live.joinPending')} onClick={() => show('join')}/>}
                        {status?.kind === 'update' && <UpdateChip onClick={takeUpdate}/>}
                        {status?.kind === 'group' && live.enabled && (live.status === 'sharing' || live.status === 'offline') &&
                            <GroupChip status={live.status} count={live.count} noPosition={live.noPosition} onClick={openGroup}
                                       meet={live.meet ? split.news ? {min: null, time: split.news.last === null ? undefined : clock(split.news.last)} : {min: everyoneMin(live.members, live.meet, live.elapsed)} : null}/>}
                        {status?.kind === 'day' && <ShownDayChip label={shownDay ? dayLabel(shownDay, lang) : shownLabel} from={shownFrom} onOpen={shownDay ? () => show('shownDay') : undefined} onBack={backToShown} onClear={() => setTrackOn(false)}/>}
                        {status?.kind === 'resort' && resort && <ResortChip resort={resort} onClick={() => show('resort')} onClose={closeResortChip}/>}
                        {status?.kind === 'offline' && <OfflineChip onClick={openOffline} view={offlineAt}/>}
                    </StatusLine>
                    </div>
                    {!wide && <div className="ml-auto shrink-0 w-11 flex flex-col items-end gap-3"><MapControls locate={locate} compass={compass}/>{homeButton}</div>}
                </div>
            </div>

            {wide && <Toolbar onDay={dayEnabled() ? openDay : undefined} onGroup={live.enabled ? toggleGroup : undefined} groupRef={groupButton} onAccount={dayEnabled() ? openAccount : undefined}
                              onMore={openMore} locate={locate} compass={compass} home={homeButton} signedIn={daySession.signedIn} initial={null}
                              sharing={live.sharing ? {count: live.count} : null} offset={chrome.toolbarOffset} compact={chrome.toolbarCompact} searchHidden={chrome.searchHidden}/>}
            <BottomBar visible={chrome.bottomBar && !meetPicking} onRoute={hasRoutes(manifest) ? openRoute : undefined} onDay={dayEnabled() ? openDay : undefined}
                       onGroup={live.enabled ? openGroup : undefined} onMore={openMore} sharingCount={live.sharing ? live.count : null}/>

            {meetPicking && <MapCross markRef={mark} inset={{bottom: 120}}/>}
            {meetPicking && (
                <div role="status" data-testid="meet-pick" className="absolute z-[1100] left-2 right-2 bottom-4 sm:left-auto sm:w-[380px] rounded-sheet glass text-ink p-2 shadow-control mb-[env(safe-area-inset-bottom)]">
                    <p className="m-0 px-2 pt-1 pb-2 text-body font-semibold">{t(mapPick === 'home' ? 'home.tapMap' : 'meet.tapMap')}</p>
                    <div className="flex items-stretch gap-2">
                        <Button variant="secondary" small className="flex-1 flex items-center justify-center gap-2" onClick={() => { const at = placeUnder(map, mark.current); if (at) onPick(at); }}><CrossIcon size={18}/>{t('route.mapCentre')}</Button>
                        <Button variant="plain" small className="shrink-0" onClick={stopMeetPicking}>{t('route.cancel')}</Button>
                    </div>
                </div>
            )}
            {live.enabled && <JoinCard open={isOpen(sheets, 'join')} resuming={live.resuming} name={live.joinName} onName={live.setJoinName}
                                       onJoin={live.join} onCancel={live.dismissJoin}/>}
            {live.enabled && <GroupSheet open={isOpen(sheets, 'group')} onClose={closeGroup} status={live.status}
                                         sessionName={live.name} suggested={myName} members={live.members} me={live.me} noPosition={live.noPosition} elapsed={live.elapsed} onStart={live.start}
                                         onInvite={() => void live.sendInvite()} onStop={live.stop} onFly={live.fly} onPasteInvite={openLinks}
                                         meet={live.meet} wide={wide} anchor={groupAnchor} rightWidth={chrome.rightWidth} count={live.count}
                                         onOpenLink={applyPastedLink} onMeetHere={meetHere} onMeetOnMap={live.canMeet ? meetOnMap : undefined}
                                         onSuggestMeet={hasRoutes(manifest) ? suggest.ask : undefined} suggesting={suggest.asking}
                                         onRouteMeetMe={hasRoutes(manifest) && live.meet ? () => routeToMeet(live.meet!) : undefined}
                                         onSplit={hasRoutes(manifest) && split.can ? () => { if (split.ask()) show('split'); } : undefined}
                                         split={split.news} onChooseWay={hasRoutes(manifest) ? chooseWay : undefined} onClearMeet={endMeet}/>}
            <LayersSheet open={isOpen(sheets, 'layers')} onClose={closeLayers} layer={activeLayer} onLayerChange={pickLayer}
                         hasHeat={!!manifest.heat} hasSun={!!(manifest.sun || manifest.suneu)} hasSurface={!!manifest.segments}
                         hasNames={!!manifest.europe} names={names} onNames={setNames} recorded={recorded} onRecorded={setRecorded}
                         hasHuts={!!manifest.huts} huts={hutsShown} onHuts={setHutsShown} faint={faint} onFaint={LIVE_URL ? setFaint : undefined}/>
            <MoreSheet open={isOpen(sheets, 'more')} onClose={closeMore} rows={moreRows({routes: hasRoutes(manifest), live: live.enabled, day: dayEnabled(), owner: daySession.owner})} onRow={onMoreRow}
                       offlineValue={offlineRowValue(savedAreas(), t)}/>
            <ContactSheet open={isOpen(sheets, 'contact')} onClose={closeContact}/>
            <LinkSheet open={isOpen(sheets, 'link')} onClose={closeLinks} onShareView={() => void shareView()} onOpen={applyPastedLink}/>
            {dayEnabled() && <>
                <DaySheet open={isOpen(sheets, 'day')} kept={held(sheets, 'day')} linkGone={linkGone} onClose={() => { setLinkGone(false); hide('day'); }} token={daySession.token} map={map} resorts={skiAreas}
                          onNeedSignIn={needDaySignIn} wide={wide} onShowDay={showDay} onAreas={openAreas} onDrawn={setDayDrawn} shared={sharedFiles}
                          signingIn={wide && isOpen(sheets, 'signIn') && signInFor.current === 'day'}
                          onSignedIn={() => setSheets(s => closeSheet(s, 'signIn'))} onCloseSignIn={() => hide('signIn')}/>
                <SignInSheet open={isOpen(sheets, 'signIn') && chrome.modal === null} plain={signInFor.current !== 'day' && signInFor.current !== 'report'}
                             onClose={() => { if (signInFor.current === 'link') dayAsked.current = null; hide('signIn'); }}
                             onSignedIn={() => setSheets(s => signInFor.current === 'account' ? replaceTop(s, 'account') : closeSheet(s, 'signIn'))}/>
                {reporting && <ReportSheet key={`${reporting.kind}:${reporting.target}`} open={isOpen(sheets, 'report')} onClose={() => hide('report')}
                                           kind={reporting.kind} target={reporting.target} token={daySession.token}
                                           onNeedSignIn={() => { signInFor.current = 'report'; show('signIn'); }}
                                           onReported={(kind, target) => {
                                               if (kind === 'descent') addHidden(hiddenFile(target));
                                               if (kind === 'track') trackFiles(target, allStats ?? []).forEach(addHidden);
                                           }}/>}
                <AccountWindow open={chrome.modal === 'account' && (isOpen(sheets, 'account') && daySession.signedIn || isOpen(sheets, 'signIn'))}
                               onClose={() => hide(isOpen(sheets, 'signIn') ? 'signIn' : 'account')} session={daySession} tab={accountTab} onTab={setAccountTab}
                               onSignedIn={() => setSheets(s => replaceTop(s, 'account'))}
                               onNeedSignIn={needDaySignIn} onShowDay={showDay} onAreas={openAreas} onDayDrawn={setDayDrawn} resorts={skiAreas} map={map} reportsTrack={reportsTrack}
                               paused={!!manifest.paused}
                               areasUrl={manifest.areas ? tileUrl(manifest, 'areas') : undefined}
                               statusUrl={manifest.eustatus ? tileUrl(manifest, 'eustatus') : undefined}/>
                <AccountSheet open={!wide && isOpen(sheets, 'account') && daySession.signedIn} onClose={() => hide('account')} token={daySession.token}
                              owner={daySession.owner} reportCount={daySession.reportCount} onSignOut={daySession.signOut}
                              paused={!!manifest.paused}
                              areasUrl={manifest.areas ? tileUrl(manifest, 'areas') : undefined}
                              statusUrl={manifest.eustatus ? tileUrl(manifest, 'eustatus') : undefined}
                              onReports={() => show('reports')} onYourDays={() => show('day')}/>
                {daySession.owner && <ReportsSheet open={!wide && isOpen(sheets, 'reports')} onClose={() => hide('reports')} token={daySession.token} track={reportsTrack}/>}
                {daySession.owner && <ReportsDock open={chrome.rightPanel === 'reports'} width={chrome.rightWidth} token={daySession.token} track={reportsTrack}
                                                  onUndock={() => setDocked(false)} onClose={() => { setDocked(false); hide('account'); }}/>}
            </>}
            <OfflineSheet map={map} manifest={manifest} open={isOpen(sheets, 'offline')} onClose={closeOffline}/>
            {pin && <PinCard open={isOpen(sheets, 'pin')} home={homeRow(pin.label)} editable={pin.mine} label={pin.label} time={pin.time} onClose={() => hide('pin')}
                             onLabel={v => setPin(p => p && {...p, label: v})} onTime={v => setPin(p => p && {...p, time: v || null})}
                             onRouteHere={routeFromMe} place={placeOn('pin', {name: pin.label?.trim() || null})} onBox={setCardBox}
                             onMeetHere={live.canMeet ? () => openMeetSet(pin.at, cleanLabel(pin.label), 'fastest', false) : undefined}
                             onShare={() => void share({kind: 'pin', at: pin.at, label: pin.label?.trim() || null, time: pin.time})}/>}
            {live.enabled && <MeetSetCard open={isOpen(sheets, 'meetSet')} label={meetDraft?.label ?? ''} suggestion={meetDraft?.suggestion}
                                          onLabel={v => setMeetDraft(d => d && {...d, label: v})} onCancel={() => hide('meetSet')}
                                          busy={setting} onSet={() => {
                                              if (!meetDraft || settingRef.current) return;
                                              settingRef.current = true; setSetting(true);
                                              void live.setMeet({lat: meetDraft.at[0], lon: meetDraft.at[1], label: cleanLabel(meetDraft.label), mode: meetDraft.mode, noLifts: meetDraft.noLifts})
                                                  .then(r => r === 'ok' ? (hide('pin'), hide('hut'), hide('meetSet')) : showToast(r === 'busy' ? 'live.busy' : 'live.offline'))
                                                  .finally(() => { settingRef.current = false; setSetting(false); });
                                          }}/>}
            {live.enabled && hasRoutes(manifest) && <>
                <SplitSheet open={isOpen(sheets, 'split')} onClose={() => hide('split')} place={split.place} busy={split.busy} lap={split.lap} onLap={split.setLap} limit={split.limit} onLimit={split.setLimit}
                            onOther={split.other} look={split.look} onLook={split.setLook} onSuggest={suggest.ask && (() => { hide('split'); show('group'); suggest.ask?.(); })}
                            onSend={() => void split.send()} sending={split.sending} onBox={split.setBox}/>
                {splitMeet && split.news && <SplitPickSheet open={isOpen(sheets, 'splitPick')} onClose={() => hide('splitPick')} ways={split.ways} news={split.news} look={split.look} onLook={split.setLook} onPick={split.pick} onBox={split.setBox}
                                title={format(t(splitMeet.by === live.me ? 'split.sent' : 'split.from'), {name: live.members.find(m => m.id === splitMeet.by)?.name ?? '?', place: splitMeet.label || t('meet.untitled')})}/>}
            </>}
            {splitBar && splitCard && <SplitBar onHeight={setBarHeight} bottom={barBottom(sunPanelShown ? panelHeight : 0, wide, chrome.bottomBar)}>{splitCard}</SplitBar>}
            {hasRoutes(manifest) && <RouteSheet key={routeStart.key} map={map} manifest={manifest} open={sheets.route} covered={routeCovered(sheets, together)} onTop={sheets.top === 'route'} onClose={closeRoute}
                                           initial={routeStart.initial} picking={picking} onPicking={setPicking} onWants={setWants} onSearch={searchForRoute} picked={picked} onShare={share}
                                           following={following} onGo={go} fix={fix} add={add} onSay={showToast} wayTap={wayTap} onComputed={(r, settled) => { setPlanned(r); setReport({key: routeStart.key, settled, planned: r}); }}
                                           onSendToGroup={live.canMeet ? m => openMeetSet(m.at, '', m.mode, m.noLifts) : undefined}
                                           wide={wide} leftWidth={chrome.leftWidth || 420} onCardHeight={setRouteCardHeight} pace={pace}
                                           bar={planned && !following ? {face: <RouteBarFace route={planned.route}/>, height: ROUTE_BAR_PX, bottom: BOTTOM_BAR + 8 + (sunPanelShown ? panelHeight : 0)} : undefined} status={reports}/>}
            {following && <FollowLayer route={planned?.route ?? null} to={planned?.to ?? null} showBar={followBarShown} lastFix={lastFix.current}
                                       stopNames={planned?.stops} onReroute={(at, passed, until) => setFix({at, passed, until})} onOpen={openFromBar} onStop={stopFollow} onArrived={splitCard && endRoute} onHeight={setBarHeight} bottom={barBottom(sunPanelShown ? panelHeight : 0, wide, chrome.bottomBar)}
                                       onProgress={p => { progress.current = p; }} pace={pace} above={splitCard}/>}
            {minimised && planned && <RouteBar route={planned.route} onOpen={() => show('route')}
                                               onClear={endRoute} onHeight={setBarHeight}
                                               bottom={barBottom(sunPanelShown ? panelHeight : 0, wide, chrome.bottomBar)} above={splitCard}/>}
            <ResortSheet status={reports} resort={isOpen(sheets, 'resort') ? resort : null} onClose={() => hide('resort')} onRun={showRun} onSpot={showSpot} onLift={showLift} onEmbed={() => show('embed')} onAddDay={dayEnabled() ? openDay : undefined} picture={missingPicture}
                         suggest={dayEnabled() ? {token: daySession.token, onNeedSignIn: needNameSignIn} : undefined}
                         weather={{sun: manifest.sun ? tileUrl(manifest, 'sun') : undefined, areas: manifest.areas ? tileUrl(manifest, 'areas') : undefined}} onOwnWeather={explainOwnWeather}
                         onShare={() => { if (resort) void shareLink(resortUrl(window.location.origin + window.location.pathname, resort), format(t(resort.estimated ? 'place.shareText' : 'resort.shareText'), {name: placeName(resort, t)}))
                             .then(r => { if (r === 'copied') showToast('share.done'); }); }}/>
            {hasRoutes(manifest) && <HomeSheet open={homeOpen} onClose={() => hide('home')} home={home} ownSpeed={pace !== null} low={low} onWay={setHomeWay}
                                              answer={!me ? 'where' : !nearHome(home, me) ? 'far' : leave.failed ? 'failed' : mine4home} board={leave.board} onBoard={leave.setBoard}
                                              onStart={startHome} onDown={startDown} onAsk={() => void leave.ask().then(ok => { if (!ok) showToast('locate.unavailable'); })}
                                              onMark={() => { setSheets(putAway); setMapPick('home'); }} onRemove={leaveHome} onOpenAgain={r => leave.own.mark(r.lines, true)}
                                              onHere={() => void locateMe().then(at => stayAt(at, null), () => showToast('locate.unavailable'))}/>}
            <EmbedSheet resort={isOpen(sheets, 'embed') ? resort : null} onClose={() => hide('embed')}/>
            <MyAreasSheet mine={ownAreas.mine} open={isOpen(sheets, 'areas')} onClose={() => hide('areas')} onArea={showArea} onShare={() => void ownAreas.share()} busy={ownAreas.busy}/>
            {shownDay && <ShownDaySheet day={shownDay} numbers={dayNumbers} stops={stops} onStop={setStopAt} open={isOpen(sheets, 'shownDay')} onClose={() => hide('shownDay')} onShare={() => void dayPicture.share()} busy={dayPicture.busy}/>}
            <DescentSheet home={homeRow()} statsUrl={descentsUrl} id={isOpen(sheets, 'descent') ? selected : null} onClose={closeDescent} onReport={onReportTrack} onRouteHere={routeHere('descent')} place={placeOn('descent', {kind: 'slope'})} onBox={setCardBox}/>
            <HutSheet home={homeRow(hut?.name ?? null)} hut={isOpen(sheets, 'hut') ? hut : null} onClose={() => hide('hut')} onBox={setCardBox}
                      onRouteHere={hasRoutes(manifest) && hut ? () => routeTo(hut.at) : undefined} place={placeOn('hut', {name: hut?.name ?? (hut && t(HUT_LABEL[hut.kind]))})}
                      onMeetHere={live.canMeet && hut ? () => openMeetSet(hut.at, cleanLabel(hut.name ?? t(HUT_LABEL[hut.kind])), 'fastest', false) : undefined}/>
            <LiftSheet home={homeRow(lift?.name ?? null)} lift={isOpen(sheets, 'lift') ? lift : null} onClose={() => hide('lift')} onBox={setCardBox}
                       status={LIVE_URL ? {...liftReports, now: reports.now, own: reports.own, faint: faintLines} : undefined}
                       onRouteHere={hasRoutes(manifest) && lift ? () => routeTo(lift.at, lift) : undefined} place={placeOn('lift', {kind: 'lift', name: lift?.name, lift: lift ?? undefined})}/>
            <EstimateSheet home={homeRow()} status={reports} snow={snowOn('estimate')} onOwnWeather={explainOwnWeather} estimate={isOpen(sheets, 'estimate') ? estimate : null} onClose={() => hide('estimate')} onRouteHere={routeHere('estimate')} place={placeOn('estimate', {kind: 'slope'})} onBox={setCardBox}/>
            {manifest.segstats && <SegmentSheet home={homeRow()} status={reports} lines={segmentLines} snow={snowOn('segment')} onOwnWeather={explainOwnWeather} statsUrl={tileUrl(manifest, 'segstats')} id={isOpen(sheets, 'segment') ? segment : null} onClose={closeSegment} onReport={onReportTrack} tracksFor={tracksFor} lastWinterFor={lastWinterFor} onShowTrack={setHighlight} kept={held(sheets, 'segment')} hidden={hidden} onRouteHere={routeHere('segment')} place={placeOn('segment', {kind: 'slope'})} onBox={setCardBox}/>}
            {tourShown && <Tour intro={tour === 'first'} parts={{routes: hasRoutes(manifest), live: live.enabled, day: dayEnabled()}} wide={wide} onEnd={endTour}
                                onSignIn={dayEnabled() && !daySession.signedIn ? () => { endTour(); openAccount(); } : undefined}/>}
        </div>
    )
}

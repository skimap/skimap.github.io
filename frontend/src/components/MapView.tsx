import {useEffect, useRef} from 'react'
import maplibregl, {GeoJSONSource, MapMouseEvent, StyleSpecification} from 'maplibre-gl'
import type {FeatureCollection, Geometry} from 'geojson'
import {LayerId} from '../legend'
import {Lang} from '../i18n'
import {applyEstimate, applySegmentFilters, buildStyle, selectionPaint, surfacePaint, trackFilters} from '../map/style'
import {Manifest} from '../map/manifest'
import {hashFor, parseHash, resolveLayer} from '../map/hash'
import {areaFeatures, NamedPlace} from '../map/resortNames'
import {avoidIcon, OTHER_HIT} from '../map/routeLayer'
import {HUT_LAYERS, hutIcon, pickHut, type Hut, type HutFeatures} from '../map/huts'
import {veilFilters} from '../map/closed'
import {overLift, type Lift} from '../map/lifts'
import {drawsNames, namesDimmed, namesPaint, namesVisibility, NamesShown} from '../map/names'
import {recordedVisibility} from '../map/recorded'
import {flatPattern, tiltChevron, wayIcon} from '../map/segments'
import type {LatLon} from '../route/graph'
import {Estimate} from '../map/estimate'
import {drawSun, lightSun, pickEdge, SUN_LIGHT, SUN_RUNS, sunLines} from '../map/sunLayer'
import type {Forecast} from '../sun/forecast'
import type {SunBlock} from '../sun/format'
import type {SlotStore} from '../sun/slot'
import {createLongPress} from '../map/longPress'
import {isMissingTile} from '../map/protocol'
import {melt} from '../map/melt'
import {reviveSources} from '../map/reviveSources'
import {onFlag} from '../map/meetLayer'
import {fitOptions, TURN_OPTIONS} from '../map/bearing'
import {areaAt, type AreaFeature, groupPadding, groupZoom, isGroup, placeOf, TRACKS_FROM} from '../map/tapArea'
import {NEARER, routePoint} from '../map/routeTap'
import {liftAt, runAt, runUnder, type SunTap} from '../map/tapRun'
import {startAt} from '../resort/pageArea'
import type {Resort} from '../resort/resorts'
import {AREA_ZOOM} from '../resort/useResort'
import {sheetPopRecently} from './useBackClose'
import {startCollapsed} from '../map/attribution'
import {openingPadding} from './barLayout'

// Share links count zoom like the old site and most web maps (256 px tiles). MapLibre draws 512 px
// tiles, so the same scale is one zoom level lower. Old links keep their scale this way.
export const HASH_ZOOM_OFFSET = 1;
/** The first view without a link: the Alpine resorts with recorded ski days (24 of the 35), as [[west, south], [east, north]]. */
const OPENING_BOUNDS: [[number, number], [number, number]] = [[9.7, 46.4], [14.2, 47.6]];
/** An embedded map opens no closer than this. */
const EMBED_ZOOM = 14.5;
/** A finger is wider than a run: a tap finds runs within this many px. */
const SUN_TAP_PAD = 12;
/** Little: a hut's sign is wide enough by itself, and what lies beside it can be tapped too. */
const HUT_TAP_PAD = 6;

interface MapViewProps {
    manifest: Manifest;
    /** The ski area of the link that the app was opened with: the map starts there, unless the address names a view. */
    start?: {box: Resort['box']; wide: boolean};
    /** The recorded ski areas, and the others that only have a name on the zoomed-out map. */
    circles: NamedPlace[];
    otherAreas: NamedPlace[];
    layer: LayerId;
    lang: Lang;
    selected: number | null;
    segment: string | null;
    /** The tapped run without recordings (its id). */
    estimate: string | null;
    /** The arrows to the low side of the selected segment, if it leans. */
    tilt: FeatureCollection<Geometry> | null;
    /** Sun mode: the runs with their skylines, the clouds and the chosen time, and the selected run (index into the block's edges). */
    sunBlock: SunBlock | null;
    sunForecast: Forecast | null;
    sunSlot: SlotStore;
    sunEdge: number | null;
    /** Descent ids to leave out (reported ones the owner hid). */
    hidden: number[];
    /** Slope section ids to leave out (hidden since the build). */
    hiddenSegments: string[];
    /** Descents drawn like the selected one (a reported track shown from the segment card). */
    highlight: number[];
    /** A day or track from the account is drawn on the map: every other track fades like behind a highlight. */
    dim?: boolean;
    /** Which of the slope and lift names are switched on. */
    names: NamesShown;
    /** The tracks and slope sections are switched on; off, only the dashed official runs are drawn. */
    recorded: boolean;
    /** The lifts and slopes that are closed today (the beginnings of their ids), to be drawn faint. */
    closed: string[];
    /** The huts, bars and toilets beside the slopes, and whether they are drawn. */
    huts: HutFeatures;
    hutsShown: boolean;
    /** A tapped hut, bar or toilet, or null for a tap beside them. */
    onHut: (h: Hut | null) => void;
    /** Another way of the planner was tapped: its place in the list that is drawn. */
    onWay?: (i: number) => void;
    onSunEdge: (e: number | null, tap?: SunTap) => void;
    /** While set, a map tap picks a route point (handed to onPick) instead of opening a card. */
    picking: boolean;
    /** The point is one of a route: on a zoomed-out map the tap first brings the map nearer (map/routeTap.ts). */
    pickingRoute?: boolean;
    onPick: (at: [number, number]) => void;
    /** A long press (500 ms) or a right-click: drop a pin there. Not while picking. */
    onDrop: (at: [number, number]) => void;
    onMap: (m: maplibregl.Map) => void;
    /** What was tapped and where ([lat, lon]); both null for a tap beside it. */
    onDescent: (id: number | null, at: LatLon | null) => void;
    onSegment: (id: string | null, at: LatLon | null) => void;
    /** A tapped European run with no tracks (its terrain-model estimate), or null. */
    onEstimate?: (e: Estimate | null, at: LatLon | null) => void;
    /** The lift whose card is open (its id): never faint. */
    lift?: string | null;
    /** A tapped lift, or null for a tap beside them; absent where lifts have no card. */
    onLift?: (l: Lift | null) => void;
    onLayer: (l: LayerId) => void;
    /** Inside another site's page: the area to open on (west, south, east, north), and the hints for a finger or a wheel,
     *  which scroll that page and not the map. Read once, when the map is made. */
    embed?: { box: [number, number, number, number] | null; hints: { touch: string; ctrl: string; cmd: string } };
}

function styleFor(p: MapViewProps): StyleSpecification {
    const style = buildStyle(p.manifest, p.layer, p.lang, p.selected, p.segment, p.sunEdge, p.hidden, p.highlight, p.dim, p.names,
        p.hiddenSegments, false, p.estimate, p.recorded, p.hutsShown, p.closed, p.lift);
    // Carry the resorts in the style itself, so a style diff never empties the source.
    (style.sources['ski-areas'] as { data: unknown }).data = areaFeatures(p.circles);
    (style.sources['resort-names'] as { data: unknown }).data = areaFeatures(p.otherAreas);
    const huts = style.sources.huts as { data: unknown } | undefined;
    if (huts) huts.data = p.huts;
    const tilt = style.sources['segment-tilt'] as { data: unknown } | undefined;
    if (tilt && p.tilt) tilt.data = p.tilt;
    const sun = style.sources[SUN_RUNS] as { data: unknown } | undefined;
    const light = style.sources[SUN_LIGHT] as { data: unknown } | undefined;
    if (sun && light && p.sunBlock) {
        const lines = sunLines(p.sunBlock);
        sun.data = lines.runs;
        light.data = lines.steps;
    }
    return style;
}

/** How strong the slope and lift names and the lift lines are, and the snow over the closed slopes. */
function applyClosed(map: maplibregl.Map, p: Pick<MapViewProps, 'dim' | 'highlight' | 'segment' | 'closed' | 'estimate' | 'lift'>): void {
    if (!map.getLayer('run-names')) return;
    const faded = namesDimmed(p.dim, p.highlight, p.segment);
    for (const [id, [prop, value]] of Object.entries(namesPaint(faded, p.closed, p.lift))) map.setPaintProperty(id, prop, value);
    for (const [id, filter] of Object.entries(veilFilters(p.closed, p.estimate, p.lift))) if (map.getLayer(id)) map.setFilter(id, filter);
}

/** What an embedded map is made with. */
function embedOptions({box, hints}: NonNullable<MapViewProps['embed']>, height: number): Partial<maplibregl.MapOptions> {
    // room for the link above and the key below, less of it in a low frame
    const room = Math.min(64, Math.round(height / 6));
    return {
        ...(box ? {bounds: box, fitBoundsOptions: {maxZoom: EMBED_ZOOM, padding: {top: room, bottom: room, left: 16, right: 16}}} : {}),
        cooperativeGestures: true,
        locale: {'CooperativeGesturesHandler.MobileHelpText': hints.touch, 'CooperativeGesturesHandler.WindowsHelpText': hints.ctrl, 'CooperativeGesturesHandler.MacHelpText': hints.cmd},
    };
}

export function writeHash(map: maplibregl.Map, layer: LayerId) {
    const c = map.getCenter();
    // keep history.state: an open sheet's entry is marked there (components/useBackClose.ts)
    window.history.replaceState(window.history.state, '', hashFor(map.getZoom() + HASH_ZOOM_OFFSET, c.lat, c.lng, layer));
}

/** A tapped circle or name: to that ski area, or to the areas of a group. */
function goToArea(map: maplibregl.Map, area: AreaFeature): void {
    if (!isGroup(area)) { map.flyTo({center: placeOf(area), zoom: AREA_ZOOM}); return; }
    const src = map.getSource('ski-areas') as GeoJSONSource, id = area.properties?.cluster_id as number;
    Promise.all([src.getClusterExpansionZoom(id), src.getClusterLeaves(id, Infinity, 0)]).then(([apart, inside]) => {
        const box = new maplibregl.LngLatBounds();
        for (const {geometry} of inside) if (geometry.type === 'Point') box.extend(geometry.coordinates as [number, number]);
        const all = map.cameraForBounds(box, fitOptions(map, {padding: groupPadding(map.getContainer())}));
        map.easeTo(all?.zoom === undefined || all.zoom <= apart + 0.5 ? {center: placeOf(area), zoom: apart + 0.5} : {...all, zoom: groupZoom(all.zoom)});
    }).catch(() => {});
}

export default function MapView(props: MapViewProps) {
    const container = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const latest = useRef(props);
    latest.current = props;
    // What the current style was built from, so an unchanged render does not rebuild it.
    const applied = useRef<unknown[]>([]);
    // The layer a pasted link asked for, until the render that shows it (see onHash).
    const pendingLayer = useRef<LayerId | null>(null);

    useEffect(() => {
        const view = parseHash(window.location.hash), {start} = latest.current;
        const map = new maplibregl.Map({
            container: container.current!,
            style: styleFor(latest.current),
            ...(view ? {center: [view.center[1], view.center[0]] as [number, number], zoom: view.zoom - HASH_ZOOM_OFFSET}
                : start ? startAt(start.box, window.innerWidth, window.innerHeight, start.wide)
                : {bounds: OPENING_BOUNDS, fitBoundsOptions: {maxZoom: 6.5, padding: openingPadding(window.innerWidth, window.innerHeight)}}),
            ...(latest.current.embed && embedOptions(latest.current.embed, window.innerHeight)),
            maxZoom: 18,
            attributionControl: {compact: true},
            ...TURN_OPTIONS,
        });
        // Credits go to the info button after a few seconds; moving or tapping the map closes them again.
        startCollapsed(map.getContainer(), close => {
            for (const ev of ['movestart', 'click'] as const) map.on(ev, close);
            return () => { for (const ev of ['movestart', 'click'] as const) map.off(ev, close); };
        });
        mapRef.current = map;
        // The travel arrows' images and the flat ground's pattern: drawn here, when a style first asks for one.
        map.on('styleimagemissing', e => {
            const icon = map.hasImage(e.id) ? null : wayIcon(e.id) ?? tiltChevron(e.id) ?? flatPattern(e.id) ?? hutIcon(e.id) ?? avoidIcon(e.id);
            if (icon) map.addImage(e.id, icon, {pixelRatio: 2});
        });
        const p = latest.current;
        applied.current = [p.manifest, p.layer, p.lang, p.circles, p.otherAreas, p.huts];
        // Exposed for the end-to-end check (frontend/e2e/smoke.mjs).
        (window as unknown as { __map?: maplibregl.Map }).__map = map;

        // A hidden list that arrived before the style loaded found no layer to filter.
        map.once('style.load', () => applySegmentFilters(map, latest.current.segment, latest.current.hiddenSegments, latest.current.recorded));
        map.once('style.load', () => applyClosed(map, latest.current));

        // Tiles an archive does not hold are expected (see map/protocol.ts); report anything else.
        map.on('error', e => { if (!isMissingTile(e.error)) console.error(e.error); });
        const stopReviving = reviveSources(map);
        map.on('moveend', () => writeHash(map, pendingLayer.current ?? latest.current.layer));
        // Long press (touch) and right-click (desktop) drop a pin. A click right after a drop is the
        // same gesture ending and must not select what lies under the finger.
        let droppedAt = -Infinity;
        const drop = (at: [number, number]) => {
            if (latest.current.picking) return;
            droppedAt = performance.now();
            latest.current.onDrop(at);
        };
        const press = createLongPress<[number, number]>(drop);
        map.on('touchstart', e => {
            if (e.points.length === 1) press.start(e.point.x, e.point.y, [e.lngLat.lat, e.lngLat.lng]); else press.cancel();
        });
        map.on('touchmove', e => press.move(e.point.x, e.point.y));
        // Not on movestart: the map pans from the third pixel on, and a finger held still drifts further than that.
        for (const ev of ['touchend', 'touchcancel'] as const) map.on(ev, press.cancel);
        map.on('contextmenu', e => {
            e.originalEvent.preventDefault();
            drop([e.lngLat.lat, e.lngLat.lng]);
        });
        map.on('click', (e: MapMouseEvent) => {
            if (performance.now() - droppedAt < 700) return;
            const near = map.getZoom() >= TRACKS_FROM;
            const area = () => near ? null : areaAt(map, e.point);
            if (latest.current.picking) {
                const at: LatLon = [e.lngLat.lat, e.lngLat.lng];
                if (!latest.current.pickingRoute) { latest.current.onPick(at); return; }
                // A slope goes before the circle of its area: whoever plans means the slope.
                const on = routePoint(map, e.point, at), there = on ? null : area();
                if (on) latest.current.onPick(on);
                else if (there) goToArea(map, there);
                else map.easeTo({center: e.lngLat, zoom: map.getZoom() + NEARER});
                return;
            }
            if (onFlag(map, e.point)) return; // useMeetMarker opens the group
            const way = latest.current.onWay && map.getLayer(OTHER_HIT) ? map.queryRenderedFeatures(e.point, {layers: [OTHER_HIT]})[0]?.properties.way : undefined;
            if (typeof way === 'number') { latest.current.onWay?.(way); return; }
            const there = area();
            if (there) { goToArea(map, there); return; }
            const hut = map.getLayer('huts') ? pickHut(map.queryRenderedFeatures([[e.point.x - HUT_TAP_PAD, e.point.y - HUT_TAP_PAD],
                [e.point.x + HUT_TAP_PAD, e.point.y + HUT_TAP_PAD]], {layers: ['huts']}), [e.lngLat.lat, e.lngLat.lng]) : null;
            if (hut) { // its card takes the place of the card of a slope
                latest.current.onSunEdge(null);
                latest.current.onSegment(null, null);
                latest.current.onDescent(null, null);
                latest.current.onEstimate?.(null, null);
                latest.current.onLift?.(null);
            }
            latest.current.onHut(hut);
            if (hut) return;
            const at: LatLon = [e.lngLat.lat, e.lngLat.lng];
            if (latest.current.layer === 'sun') {
                if (!map.getLayer('sun-hit')) return;
                const edge = !near ? null : pickEdge(map.queryRenderedFeatures([[e.point.x - SUN_TAP_PAD, e.point.y - SUN_TAP_PAD], [e.point.x + SUN_TAP_PAD, e.point.y + SUN_TAP_PAD]], {layers: ['sun-hit']}));
                latest.current.onSunEdge(edge, edge === null ? undefined : {at, run: runUnder(map, e.point, latest.current.sunBlock?.edges[edge]?.name ?? null)});
                latest.current.onLift?.(near && edge === null ? liftAt(map, e.point, at) : null);
                return;
            }
            if (latest.current.layer !== 'piste') return;
            const run = near ? runAt(map, e.point, latest.current.onLift ? at : undefined) : null;
            const lift = run && 'lift' in run ? run.lift : null;
            latest.current.onLift?.(lift);
            if (run && 'segment' in run) {
                latest.current.onSegment(run.segment, at);
                return;
            }
            const descent = run && 'descent' in run ? run.descent : null;
            latest.current.onDescent(descent, descent === null ? null : at);
            if (descent !== null) return;
            latest.current.onSegment(null, null);
            const estimate = run && 'estimate' in run ? run.estimate : null;
            latest.current.onEstimate?.(estimate, estimate === null ? null : at);
        });
        // There in the Sun view as well, where a tap needs a run of its own.
        const SLOPE_TAPS = ['segments-hit', 'eu-runs-hit', 'eu-covered-hit'];
        const hover = [OTHER_HIT, 'huts', 'segments-hit', 'descents-hit', 'eu-runs-hit', 'eu-covered-hit', 'sun-hit'];
        map.on('mousemove', e => {
            const near = map.getZoom() >= TRACKS_FROM;
            const layers = (near ? hover : [OTHER_HIT]).filter(id => map.getLayer(id) && !(latest.current.layer === 'sun' && SLOPE_TAPS.includes(id)));
            map.getCanvas().style.cursor = latest.current.picking ? 'crosshair'
                : (layers.length && map.queryRenderedFeatures(e.point, {layers}).length) || (!near && areaAt(map, e.point))
                    || (near && latest.current.onLift && drawsNames(latest.current.layer) && overLift(map, e.point)) ? 'pointer' : '';
        });

        // A link pasted into the same tab.
        const onHash = () => {
            // Popping a sheet's history entry restores the hash from when the sheet opened: not a pasted
            // link. Keep the map where it is and put its position back in the address.
            if (sheetPopRecently(window.location.href)) { writeHash(map, latest.current.layer); return; }
            const v = parseHash(window.location.hash);
            if (!v) return;
            // moveend (inside jumpTo or later) would write the layer of the last render: the pasted layer must win,
            // or a reload before the next render drops /sun or /heat.
            pendingLayer.current = resolveLayer(v.layer ?? latest.current.layer, latest.current.manifest);
            map.jumpTo({center: [v.center[1], v.center[0]], zoom: v.zoom - HASH_ZOOM_OFFSET});
            if (v.layer) latest.current.onLayer(v.layer);
            writeHash(map, pendingLayer.current);
        };
        window.addEventListener('hashchange', onHash);
        props.onMap(map);
        return () => {
            window.removeEventListener('hashchange', onHash);
            stopReviving();
            map.remove();
            mapRef.current = null;
        };
        // The map is created once; later prop changes go through the effects below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Another look of the map melts in. Before the effects below, which change it.
    const look = [props.layer, props.recorded, props.hutsShown, JSON.stringify(props.names), props.closed.length].join();
    const looked = useRef(look);
    useEffect(() => {
        if (looked.current === look) return;
        looked.current = look;
        if (mapRef.current) melt(mapRef.current);
    }, [look]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const inputs = [props.manifest, props.layer, props.lang, props.circles, props.otherAreas, props.huts];
        if (inputs.every((v, i) => v === applied.current[i])) return;
        applied.current = inputs;
        pendingLayer.current = null;
        map.setStyle(styleFor(props), {diff: true});
        if (window.location.hash) writeHash(map, props.layer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.manifest, props.layer, props.lang, props.circles, props.otherAreas, props.huts]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map?.getLayer('descent-selected')) return;
        for (const [id, filter] of Object.entries(trackFilters(props.selected, props.hidden, props.highlight))) {
            if (map.getLayer(id)) map.setFilter(id, filter ?? null);
        }
        for (const [id, opacity] of Object.entries(selectionPaint(props.selected, props.highlight, props.dim))) map.setPaintProperty(id, 'line-opacity', opacity);
        const showing = props.selected !== null || props.highlight.length > 0 || !!props.dim;
        for (const [id, [prop, value]] of Object.entries(surfacePaint(showing, false, props.estimate))) {
            if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
        }
        applyEstimate(map, props.estimate);
    }, [props.estimate, props.selected, props.hidden, props.highlight, props.dim]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map?.getLayer('run-names')) return;
        for (const [id, visibility] of Object.entries(namesVisibility(props.names, drawsNames(props.layer)))) {
            map.setLayoutProperty(id, 'visibility', visibility);
        }
    }, [props.names, props.layer]);

    useEffect(() => {
        if (mapRef.current) applyClosed(mapRef.current, props);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.dim, props.highlight, props.segment, props.closed, props.estimate, props.lift]);

    useEffect(() => {
        const map = mapRef.current;
        // Before the lines, so that they never show without their light.
        if (map && props.sunBlock) return lightSun(map, props.sunBlock, props.sunForecast, props.sunSlot);
    }, [props.sunBlock, props.sunForecast, props.sunSlot]);

    useEffect(() => {
        if (mapRef.current) drawSun(mapRef.current, props.sunBlock);
    }, [props.sunBlock]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map?.getLayer('sun-selected')) return;
        map.setFilter('sun-selected', ['==', ['get', 'e'], props.sunEdge ?? -1]);
    }, [props.sunEdge]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map?.getLayer('segments-dim')) return;
        map.setPaintProperty('segments-dim', 'fill-opacity', props.segment === null ? 0 : 0.6);
        (map.getSource('segment-tilt') as GeoJSONSource | undefined)
            ?.setData(props.segment !== null && props.tilt ? props.tilt : {type: 'FeatureCollection', features: []});
    }, [props.segment, props.tilt]);

    useEffect(() => {
        const map = mapRef.current;
        if (map) applySegmentFilters(map, props.segment, props.hiddenSegments, props.recorded);
    }, [props.segment, props.hiddenSegments, props.recorded]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        for (const [id, visibility] of Object.entries(recordedVisibility(props.recorded, props.layer))) {
            if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility);
        }
    }, [props.recorded, props.layer]);

    useEffect(() => {
        const map = mapRef.current;
        for (const id of HUT_LAYERS) if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', props.hutsShown ? 'visible' : 'none');
    }, [props.hutsShown]);

    return <div ref={container} className="absolute inset-0" data-testid="map"/>;
}

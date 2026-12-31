// One MapLibre style for the whole map: the self-hosted winter basemap, hillshading, the
// descents in piste colours (or the heat map) and the clustered ski areas.
import type {ExpressionSpecification, FilterSpecification, LayerSpecification, Map as MapLibreMap, StyleSpecification} from 'maplibre-gl'
import {Flavor, layers as basemapLayers, namedFlavor} from '@protomaps/basemaps'
import {CONTOUR_COLOR, LayerId, LIFT_COLOR, LIFT_NAME_COLOR, PISTE_LEGEND, PISTE_LIMITS, RISE_COLOR, SUN_COLORS} from '../legend'
import type {Lang} from '../i18n'
import {Manifest, TILES_BASE, tileUrl} from './manifest'
import {FLAT_PATTERN, GRADE_COLORS, TILT_COLOR} from './segments'
import {veilLayers} from './closed'
import {NAMES_ON, nameLayers, namesDimmed, NamesShown} from './names'
import {hutLayer, splitPlaces} from './huts'
import {recordedVisibility} from './recorded'
import {resortNameLayers} from './resortNames'
import {TRACKS_FROM} from './tapArea'

const PISTE_COLORS = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
/** A descent piece by its class: the eight shades, or 9 for a rise. Class 8 (lifts) is filtered out. */
const PIECE_COLOR = ['match', ['get', 'c'], ...PISTE_COLORS.flatMap((col, i) => [i, col]), 9, RISE_COLOR,
    PISTE_COLORS[0]] as unknown as ExpressionSpecification;
/** The travel icon of an arrows feature: `k` 'a' one way, '2' both ways, 'u' uphill. */
const WAY_SHAPE: ExpressionSpecification = ['match', ['get', 'k'], '2', 'two', 'u', 'chevron', 'arrow'];
/** The arrows' images: white on the dark shades, all dark while the shades are faded (a selected segment or
 *  a shown day), where a white one would be lost. */
function wayImage(faded: boolean): ExpressionSpecification {
    return ['concat', 'way-', WAY_SHAPE, faded ? '-dark' : ['case', ['==', ['get', 'w'], 1], '-white', '-dark']];
}
/** An arrow needs a segment 1.5 arrows long on the screen: metres, per zoom, at the Alps' latitude. Chevrons
 *  follow their own spacing. */
const WAY_FITS: FilterSpecification = ['all', ['match', ['get', 'k'], ['a', '2', 'u'], true, false],
    ['any', ['==', ['get', 'k'], 'u'], ['>=', ['get', 'len'], ['step', ['zoom'], 40, 16, 20, 17, 10, 18, 5]]]];
/** The low edge of the chosen section as a yellow band with a dark and a white edge, and dark chevrons that point
 *  down. It lies outside the section: moved out by half its width, to the side `s` of the line. */
function tiltLayers(layout: {visibility: 'visible' | 'none'}): LayerSpecification[] {
    const width: ExpressionSpecification = ['get', 'w'];
    const out: ExpressionSpecification = ['*', ['get', 's'], ['-', ['/', width, 2], 1]];
    const bands: [string, string, number][] = [['segment-tilt-halo', '#ffffff', 7], ['segment-tilt-casing', '#141a26', 3.5], ['segment-tilt', TILT_COLOR, 0]];
    return [
        ...bands.map(([id, color, more]): LayerSpecification => ({
            id, type: 'line', source: 'segment-tilt', layout: {...layout, 'line-join': 'round', 'line-cap': 'round'},
            paint: {'line-color': color, 'line-width': ['+', width, more], 'line-offset': out},
        })),
        {
            id: 'segment-tilt-chevrons', type: 'symbol', source: 'segment-tilt',
            layout: {...layout, 'symbol-placement': 'line', 'symbol-spacing': 18, 'icon-rotation-alignment': 'map',
                'icon-image': ['case', ['==', ['get', 's'], 1], 'tilt-right', 'tilt-left'], 'icon-size': ['/', width, 20],
                // in px of the image at size 1, and the size scales it: 9 px at a band of 20, as the band's own way out
                'icon-offset': ['case', ['==', ['get', 's'], 1], ['literal', [0, 9]], ['literal', [0, -9]]],
                'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0},
        },
    ];
}
const SNOW = '#f6f8fb';
const ICE = '#eef3f9';

/** In a new tab: an embedded map cannot show another site in its frame, and the app stays open. */
const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
/** Everybody openskidata.org asks to credit wherever its data is shown. */
const SKI_DATA = `Runs, lifts: ${link('https://openskidata.org', 'OpenSkiData')} / ${link('https://openskimap.org', 'OpenSkiMap.org')} © OpenStreetMap contributors, `
    + `${link('https://skimap.org', 'Skimap.org')}, ${link('https://whosonfirst.org', 'Who’s On First')}, ${link('https://mapterhorn.com/attribution', '© Mapterhorn')}`;

/** MapLibre leaves out an attribution that another one contains, so `tracks` begins with `europe`. */
export const ATTRIBUTION = {
    basemap: `${link('https://protomaps.com', 'Protomaps')} © ${link('https://openstreetmap.org/copyright', 'OpenStreetMap contributors')}`,
    hillshade: `${link('https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model', 'Copernicus DEM GLO-30')} © DLR, Airbus`
        + ` (${link('https://github.com/skimap/skimap.github.io/blob/main/DATA-LICENSE.md', 'data licences')})`,
    sun: `Weather: ${link('https://open-meteo.com/', 'Open-Meteo.com')} (CC BY 4.0) · Trees: ETH Zurich, Lang et al. 2022 (CC BY 4.0)`,
    europe: SKI_DATA,
    tracks: `${SKI_DATA} · Tracks: siterkep.hu`,
};

/** Line width at the demo's scale, multiplied by k. */
export function lineWidth(k = 1): ExpressionSpecification {
    return ['interpolate', ['exponential', 1.5], ['zoom'], 6, 1.1 * k, 10, 1.8 * k, 13, 3 * k, 16, 7 * k, 18, 11 * k];
}

function winterFlavor(): Flavor {
    const light = namedFlavor('light');
    return {
        ...light,
        background: SNOW,
        earth: SNOW,
        glacier: ICE,
        landcover: {
            ...light.landcover!,
            grassland: SNOW, barren: SNOW, farmland: SNOW, scrub: SNOW,
            urban_area: '#eceff3', glacier: ICE,
        },
    } as Flavor;
}

// The archive holds the region tier to this zoom and the detail tier only around the tracks. Past
// it MapLibre asks for tiles that do not exist elsewhere, and vector sources never fall back to a
// parent tile. A second source capped at this zoom overzooms the region tier everywhere.
export const REGION_MAX_ZOOM = 10;

// The reduced copy drawn from it: ground, water, main roads, boundaries and place names.
const LOW_GROUND = new Set(['earth', 'landcover', 'landuse_park', 'landuse_urban_green', 'water', 'water_river',
    'roads_other', 'roads_minor', 'roads_major', 'roads_highway', 'roads_rail', 'boundaries_country', 'boundaries']);
const LOW_LABELS = new Set(['places_subplace', 'places_region', 'places_locality', 'places_country']);

const BASE_OPACITY = {'pieces-casing': 0.92, 'pieces-lifts': 1, 'pieces-piste': 1} as const;
type PieceLayer = keyof typeof BASE_OPACITY;

/** The test "this descent is the selected one or one of the highlighted ones" (a reported track shown from
 *  the segment card looks like a selected descent); null when there is neither. */
function pickedTest(selected: number | null, highlight: number[]): ExpressionSpecification | null {
    const one: ExpressionSpecification | null = selected === null ? null : ['==', ['get', 'd'], selected];
    if (!highlight.length) return one;
    const many: ExpressionSpecification = ['in', ['get', 'd'], ['literal', highlight]];
    return one ? ['any', one, many] : many;
}

/** The highlighted ids that are not hidden: a reported (hidden) track has nothing to light, and a highlight
 *  that matches no drawn descent would dim the whole map. */
export function visibleHighlight(highlight: number[], hidden: number[]): number[] {
    return hidden.length ? highlight.filter(id => !hidden.includes(id)) : highlight;
}

/** line-opacity per track layer: with a descent selected (or some highlighted), every other one fades back.
 *  `dim`: a day or track from the account is drawn on top, so all of them fade (a pick still wins). */
export function selectionPaint(selected: number | null, highlight: number[] = [], dim = false): Record<PieceLayer, number | ExpressionSpecification> {
    const out = {} as Record<PieceLayer, number | ExpressionSpecification>;
    const test = pickedTest(selected, highlight);
    for (const [id, base] of Object.entries(BASE_OPACITY) as [PieceLayer, number][]) {
        out[id] = test === null ? (dim ? 0.3 : base) : ['case', test, base, 0.3];
    }
    return out;
}

const isEstimate = (id: string): ExpressionSpecification => ['==', ['get', 'id'], id];

/** The steepness wash, the contours and the dashed estimates, faded far back while a recorded track is shown (a tapped one, or the
 *  segment card's Show), so its lines stand out on a dark wash. [paint property, value] per layer, set live by
 *  the map. `detail`: the Studio's look, where the wash fades in over the recorded lines. `estimate`: a tapped run without
 *  recordings, which stays while the other estimates fade. */
export function surfacePaint(showing: boolean, detail = false, estimate: string | null = null): Record<'surface-wash' | 'surface-contours' | 'segment-grade' | 'segment-flat' | 'eu-runs' | 'eu-pieces' | 'eu-covered', [string, number | ExpressionSpecification]> {
    const wash = showing ? 0.15 : 1;
    const estimated = (base: number): number | ExpressionSpecification =>
        estimate === null ? (showing ? 0.3 : base) : ['case', isEstimate(estimate), base, showing ? 0.3 : 0.35];
    return {
        'surface-wash': ['raster-opacity', detail ? ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, wash] : wash],
        'surface-contours': ['line-opacity', showing ? 0.25 : 0.8],
        'segment-grade': ['fill-opacity', showing ? 0.25 : 0.82],
        'segment-flat': ['fill-opacity', showing ? 0.2 : 1],
        'eu-runs': ['line-opacity', estimated(0.85)],
        'eu-pieces': ['line-opacity', estimated(0.9)],
        'eu-covered': ['line-opacity', estimated(0.9)],
    };
}

/** A grade property (%) in the legend's piste colours, for the European estimates. */
export function estimateColor(prop: 'avg' | 'g'): ExpressionSpecification {
    return ['step', ['get', prop], PISTE_COLORS[0], ...PISTE_LIMITS.flatMap((limit, i) => [limit, PISTE_COLORS[i + 1]])] as
        unknown as ExpressionSpecification;
}

const visible = (on: boolean) => ({visibility: on ? 'visible' : 'none'} as const);

/** Width in px at zoom 16, scaled over the zoom range like the piste lines. */
const sunWidth = (px: number) => lineWidth(px / 7);

/** Matches no feature. Not `d == -1`: the lift and climb pieces carry d -1, so that test drew every lift
 *  ride as a light-blue run on top of the map. */
const NONE: FilterSpecification = ['boolean', false];

/** The filters of the layers that draw descents, with the hidden descents (reported ones, see day/hidden.ts)
 *  taken out. Without any hidden descent they are exactly the layers' own filters. */
export function trackFilters(selected: number | null, hidden: number[] = [], highlight: number[] = []): Record<string, FilterSpecification | undefined> {
    const picked = pickedTest(selected, highlight);
    const base: Record<string, FilterSpecification | undefined> = {
        'descent-selected': (picked ?? ['==', ['get', 'd'], -1]) as FilterSpecification,
        'pieces-casing': undefined,
        'pieces-lifts': ['==', ['get', 'c'], 8],
        'pieces-piste': ['!=', ['get', 'c'], 8],
        'descents-hit': undefined,
        'pieces-neutral': undefined,
        // A tapped or shown track (the segment card's Show) is drawn again on top of everything it would hide under.
        'highlight-casing': picked ? picked as FilterSpecification : NONE,
        'highlight-piste': picked ? ['all', ['!=', ['get', 'c'], 8], picked] as FilterSpecification : NONE,
    };
    if (!hidden.length) return base;
    const notHidden: FilterSpecification = ['!', ['in', ['get', 'd'], ['literal', hidden]]];
    return Object.fromEntries(Object.entries(base).map(([id, f]) => [id, f ? ['all', f, notHidden] as FilterSpecification : notHidden]));
}

/** Flat ground where slopes meet; the archive of an older build marks none. */
const FLAT: FilterSpecification = ['==', ['get', 'f'], 1];

/** The filters of the slope section layers, with the sections hidden since the build (see day/hidden.ts) taken
 *  out, and of the layer drawing their stretch as an official run instead. `breaks` and `contours` carry no
 *  section id and stay until the next build, like the steepness wash. `recorded` off: the sections are not
 *  drawn (see recorded.ts), and every stretch they cover is an official run. */
export function segmentFilters(segment: string | null, hidden: string[] = [], recorded = true): Record<string, FilterSpecification | undefined> {
    const mine: FilterSpecification = ['==', ['get', 'id'], segment ?? ''];
    const base: Record<string, FilterSpecification | undefined> = {
        'segment-ground': undefined,
        'segment-grade': ['has', 'g'],
        'segments-dim': ['!=', ['get', 'id'], segment ?? ''],
        'segment-selected-casing': mine,
        'segment-selected': mine,
        'segment-way': WAY_FITS,
        'segment-way-selected': mine,
        'segments-hit': undefined,
        'segment-flat': FLAT,
    };
    const covered: FilterSpecification | undefined = !recorded ? undefined : hidden.length ? ['in', ['get', 'seg'], ['literal', hidden]] : NONE;
    if (!hidden.length) return {...base, 'eu-covered': covered};
    const notHidden: FilterSpecification = ['!', ['in', ['get', 'id'], ['literal', hidden]]];
    return {...Object.fromEntries(Object.entries(base).map(([id, f]) =>
        [id, f ? ['all', f, notHidden] as FilterSpecification : notHidden])), 'eu-covered': covered};
}

/** Puts segmentFilters on the layers a live map has. */
export function applySegmentFilters(map: Pick<MapLibreMap, 'getLayer' | 'setFilter'>, segment: string | null, hidden: string[], recorded = true): void {
    for (const [id, filter] of Object.entries(segmentFilters(segment, hidden, recorded))) {
        if (map.getLayer(id)) map.setFilter(id, filter ?? null);
    }
}

const estimateFilter = (id: string | null): FilterSpecification => id === null ? NONE : isEstimate(id) as FilterSpecification;

/** Marks the tapped run without recordings on a live map; surfacePaint fades the others. */
export function applyEstimate(map: Pick<MapLibreMap, 'getLayer' | 'setFilter'>, id: string | null): void {
    for (const l of ['eu-selected-casing', 'eu-covered-selected-casing', 'eu-selected', 'eu-covered-selected']) if (map.getLayer(l)) map.setFilter(l, estimateFilter(id));
}

/** Every layer of the basemap in two, each in the other's place: from the small file below zoom 11, from the big one above. */
function farAndNear(layers: LayerSpecification[]): LayerSpecification[] {
    const from = REGION_MAX_ZOOM + 1;
    return layers.flatMap(l => {
        if (!('source' in l) || l.source !== 'basemap') return [l];
        const near = {...l, minzoom: Math.max(l.minzoom ?? 0, from)}, far = {...l, id: `far-${l.id}`, source: 'basemap-low', maxzoom: Math.min(l.maxzoom ?? from, from)};
        return [...((l.minzoom ?? 0) < from ? [far] : []), ...((l.maxzoom ?? Infinity) > from ? [near] : [])] as LayerSpecification[];
    });
}

/** `detail`: the Studio's look, with dividing lines, travel arrows and the recorded lines on every slope section.
 *  The public map shows only the steepness colours and the height lines there. `recorded`: the switch for all
 *  that is drawn from recordings (see recorded.ts). */
export function buildStyle(m: Manifest, layer: LayerId, lang: Lang, selected: number | null = null,
                          segment: string | null = null, sunEdge: number | null = null,
                          hidden: number[] = [], highlight: number[] = [], dimmed = false,
                          names: NamesShown = NAMES_ON, hiddenSegments: string[] = [], detail = false, estimate: string | null = null, recorded = true, huts = true, closed: string[] = [], lift: string | null = null): StyleSpecification {
    // Without sun data the sun layer is the piste layer.
    const hasSun = !!(m.sun || m.suneu);
    const sun = layer === 'sun' && hasSun;
    const piste = layer === 'piste' || (layer === 'sun' && !hasSun);
    const light = piste || sun;
    const heat = layer === 'heat' && !!m.heat;
    const sources: StyleSpecification['sources'] = {
        tracks: {type: 'vector', url: tileUrl(m, 'tracks'), attribution: ATTRIBUTION.tracks},
        'ski-areas': {type: 'geojson', data: {type: 'FeatureCollection', features: []}, cluster: true, clusterRadius: 50},
        'resort-names': {type: 'geojson', data: {type: 'FeatureCollection', features: []}},
    };
    let base: LayerSpecification[] = [];
    let lowBase: LayerSpecification[] = [];
    if (m.basemap) {
        sources.basemap = {type: 'vector', url: tileUrl(m, 'basemap'), attribution: ATTRIBUTION.basemap};
        const flavor = light ? winterFlavor() : namedFlavor('dark');
        base = basemapLayers('basemap', flavor, {lang}) as LayerSpecification[];
        sources['basemap-low'] = {type: 'vector', url: tileUrl(m, m.basemaplow ? 'basemaplow' : 'basemap'), maxzoom: REGION_MAX_ZOOM, attribution: ATTRIBUTION.basemap};
        // Same layers, same paint, from the capped source; ids get a prefix. Below zoom 11 the full source
        // serves the same tiles, so the copy starts exactly where the full source switches to z11 tiles.
        lowBase = (basemapLayers('basemap-low', flavor, {lang}) as LayerSpecification[])
            .filter(l => LOW_GROUND.has(l.id) || LOW_LABELS.has(l.id))
            .map(l => ({...l, id: `low-${l.id}`, minzoom: Math.max(l.minzoom ?? 0, REGION_MAX_ZOOM + 1)}));
    } else {
        base = [{id: 'background', type: 'background', paint: {'background-color': light ? SNOW : '#1e1e24'}}];
    }
    if (m.hillshade) {
        sources.hillshade = {type: 'raster-dem', url: tileUrl(m, 'hillshade'), encoding: 'terrarium', tileSize: 256,
            attribution: ATTRIBUTION.hillshade};
    }
    if (m.euhillshade) {
        sources.euhillshade = {type: 'raster-dem', tiles: [`${TILES_BASE}/${m.euhillshade}`], minzoom: 8, maxzoom: 10,
            encoding: 'terrarium', tileSize: 256, attribution: ATTRIBUTION.hillshade};
    }
    if (m.europe) {
        sources.europe = {type: 'vector', url: tileUrl(m, 'europe'), attribution: ATTRIBUTION.europe};
    }
    if (m.huts) {
        sources.huts = {type: 'geojson', data: {type: 'FeatureCollection', features: []}};
    }
    if (m.heat) {
        sources.heat = {type: 'raster', url: tileUrl(m, 'heat'), tileSize: 512};
    }

    if (m.surface) {
        sources.surface = {type: 'raster', url: tileUrl(m, 'surface'), tileSize: 512};
    }
    if (m.segments) {
        sources.segments = {type: 'vector', url: tileUrl(m, 'segments')};
        sources['segment-tilt'] = {type: 'geojson', data: {type: 'FeatureCollection', features: []}};
    }
    if (hasSun) {
        sources.sun = {type: 'geojson', data: {type: 'FeatureCollection', features: []}, attribution: ATTRIBUTION.sun};
        // tolerance 0: a step of 20 m must not be simplified away on the zoomed-out map.
        sources['sun-light'] = {type: 'geojson', data: {type: 'FeatureCollection', features: []}, tolerance: 0};
    }

    const ground = base.filter(l => l.type !== 'symbol');
    const labels = base.filter(l => l.type === 'symbol');
    const places = m.huts ? labels.filter(l => l.id === 'pois') : [];
    // Right above the background and under everything else; its labels sit under the full ones, so where both tiers draw a name
    // symbol collision keeps the full one.
    const lowGround = lowBase.filter(l => l.type !== 'symbol');
    const lowLabels = lowBase.filter(l => l.type === 'symbol');
    const firstRoad = ground.findIndex(l => l.id.startsWith('roads'));
    const relief: LayerSpecification[] = [];
    if (m.basemap) {
        relief.push({
            id: 'winter-sports', type: 'fill', source: 'basemap', 'source-layer': 'landuse',
            filter: ['==', ['get', 'kind'], 'winter_sports'], layout: visible(light),
            paint: {'fill-color': ICE, 'fill-opacity': 0.8},
        });
    }
    /** The thicker height lines: every 25 m among the Studio's 5 m lines, every 50 m among the public map's 10 m ones. */
    const thickLine: ExpressionSpecification = detail ? ['==', ['get', 'm'], 1] : ['==', ['%', ['get', 'e'], 50], 0];
    const shade = (id: string, source: string): LayerSpecification => ({
        id, type: 'hillshade', source,
        // The 30 m DEM's shading blurs into stripes up close; where the measured surface draws
        // its own contours it fades back so they stand out.
        paint: {'hillshade-exaggeration': !light ? 0.2 : m.surface
                ? ['interpolate', ['linear'], ['zoom'], 13, 0.35, 14.6, 0.08] : 0.35,
            'hillshade-shadow-color': '#8a96a8',
            'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#8a96a8'},
    });
    // Coarse shading under every European run, beneath the track resorts' finer one.
    if (m.euhillshade) relief.push(shade('eu-hillshade', 'euhillshade'));
    if (m.hillshade) relief.push(shade('hillshade', 'hillshade'));
    const groundLayers = firstRoad < 0 ? [...ground, ...relief]
        : [...ground.slice(0, firstRoad), ...relief, ...ground.slice(firstRoad)];

    const dim = selectionPaint(selected, highlight, dimmed);
    const filters = trackFilters(selected, hidden, highlight);
    // no `filter` key at all where a layer has none
    const flt = (id: string) => filters[id] ? {filter: filters[id]} : {};
    const tracks: LayerSpecification[] = [
        {
            id: 'descent-selected', type: 'line', source: 'tracks', 'source-layer': 'descents',
            filter: filters['descent-selected'], layout: {...visible(piste), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': '#141a26', 'line-width': lineWidth(2.8), 'line-opacity': 0.85},
        },
        {
            id: 'pieces-casing', type: 'line', source: 'tracks', 'source-layer': 'pieces', ...flt('pieces-casing'),
            layout: {...visible(light), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': '#ffffff', 'line-width': lineWidth(1.6), 'line-opacity': dim['pieces-casing']},
        },
        {
            id: 'pieces-lifts', type: 'line', source: 'tracks', 'source-layer': 'pieces',
            filter: filters['pieces-lifts'], layout: visible(light),
            paint: {'line-color': LIFT_COLOR, 'line-width': lineWidth(0.8), 'line-dasharray': [2, 2], 'line-opacity': dim['pieces-lifts']},
        },
        {
            id: 'pieces-piste', type: 'line', source: 'tracks', 'source-layer': 'pieces',
            filter: filters['pieces-piste'], layout: {...visible(piste), 'line-cap': 'round', 'line-join': 'round'},
            paint: {
                'line-color': PIECE_COLOR,
                'line-width': lineWidth(),
                'line-opacity': dim['pieces-piste'],
            },
        },
        {
            // Invisible and wide, so a finger finds a descent.
            id: 'descents-hit', type: 'line', source: 'tracks', 'source-layer': 'descents', ...flt('descents-hit'),
            layout: visible(piste), paint: {'line-color': '#000000', 'line-opacity': 0, 'line-width': 14},
        },
    ];
    // Sun mode: the runs in one neutral colour underneath, so a run without sun data still shows.
    const neutral: LayerSpecification = {
        id: 'pieces-neutral', type: 'line', source: 'tracks', 'source-layer': 'descents', ...flt('pieces-neutral'),
        layout: {...visible(sun), 'line-cap': 'round', 'line-join': 'round'},
        paint: {'line-color': '#b9c1ce', 'line-width': lineWidth()},
    };
    const sunLayers: LayerSpecification[] = hasSun ? [
        {
            id: 'sun-selected', type: 'line', source: 'sun', filter: ['==', ['get', 'e'], sunEdge ?? -1],
            layout: {...visible(sun), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': '#141a26', 'line-width': sunWidth(13)},
        },
        {
            id: 'sun-casing', type: 'line', source: 'sun', layout: {...visible(sun), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': '#ffffff', 'line-width': sunWidth(9)},
        },
        {
            // Round ends: every step along a run is a line of its own (map/sunLayer.ts), and flat ends would leave gaps in the bends.
            id: 'sun-pieces', type: 'line', source: 'sun-light', layout: {...visible(sun), 'line-cap': 'round', 'line-join': 'round'},
            paint: {
                'line-color': ['interpolate', ['linear'], ['coalesce', ['feature-state', 'lit'], 0], 0, SUN_COLORS.shade,
                    1, ['interpolate', ['linear'], ['coalesce', ['feature-state', 'tone'], 0], 0, SUN_COLORS.sun, 1, SUN_COLORS.dim, 2, SUN_COLORS.flat]] as ExpressionSpecification,
                'line-width': sunWidth(6),
            },
        },
        {
            // Invisible and wide, so a finger finds a run.
            id: 'sun-hit', type: 'line', source: 'sun', layout: visible(sun),
            paint: {'line-color': '#000000', 'line-opacity': 0, 'line-width': 16},
        },
    ] : [];
    const surface: LayerSpecification[] = [];
    const sections = segmentFilters(segment, hiddenSegments, recorded);
    const only = (id: string) => sections[id] ? {filter: sections[id]} : {};
    const fade = surfacePaint(selected !== null || highlight.length > 0 || dimmed, detail, estimate);
    const covers = !!(m.surface && m.segments && !detail);
    if (covers) {
        surface.push({
            // Covers the recorded lines behind a slope section, so only its colours and height lines show.
            id: 'segment-ground', type: 'fill', source: 'segments', 'source-layer': 'segments', minzoom: 14,
            ...only('segment-ground'), layout: visible(piste),
            paint: {'fill-color': SNOW, 'fill-opacity': 1, 'fill-antialias': false},
        });
    }
    if (m.surface) {
        surface.push({
            id: 'surface-wash', type: 'raster', source: 'surface', minzoom: 14, layout: visible(piste),
            paint: {'raster-opacity': fade['surface-wash'][1], 'raster-resampling': 'linear',
                'raster-fade-duration': 0},
        });
    }
    if (m.segments) {
        surface.push(
            {
                // A slope section whose grade was set by hand, in its grade colour.
                id: 'segment-grade', type: 'fill', source: 'segments', 'source-layer': 'segments', minzoom: 14,
                ...only('segment-grade'), layout: visible(piste),
                paint: {'fill-color': ['match', ['get', 'g'], 0, GRADE_COLORS[0], 1, GRADE_COLORS[1], GRADE_COLORS[2]],
                    'fill-opacity': fade['segment-grade'][1]},
            },
            {
                // Dashes on flat ground: its pale colour is in the wash and fades into the slopes around it.
                id: 'segment-flat', type: 'fill', source: 'segments', 'source-layer': 'segments', minzoom: 14,
                ...only('segment-flat'), layout: visible(piste),
                paint: {'fill-pattern': FLAT_PATTERN, 'fill-opacity': fade['segment-flat'][1]},
            },
            {
                // Thin and dark with no white casing: the thin-data hatching in the wash is white
                // stripes, and white contours ran together with it.
                // The build has a line every 5 m; the public map draws every second one.
                id: 'surface-contours', type: 'line', source: 'segments', 'source-layer': 'contours', layout: visible(piste),
                ...(detail ? {} : {filter: ['==', ['%', ['get', 'e'], 10], 0] as FilterSpecification}),
                paint: {'line-color': CONTOUR_COLOR, 'line-opacity': fade['surface-contours'][1], 'line-width': ['interpolate', ['linear'], ['zoom'],
                    14, ['case', thickLine, 1.4, 0.9], 17, ['case', thickLine, 2.4, 1.4]]},
            },
            ...(detail ? [{
                id: 'segment-breaks', type: 'line', source: 'segments', 'source-layer': 'breaks', layout: visible(piste),
                paint: {'line-color': '#141a26', 'line-opacity': 0.7, 'line-width': 1, 'line-dasharray': [3, 2]},
            }] as LayerSpecification[] : []),
            // The stretch of a section hidden since the build, drawn like an estimate until the next build makes
            // it one. Above the wash and lines of the old build, which would hide it.
            ...(m.europe ? [{
                id: 'eu-covered', type: 'line', source: 'europe', 'source-layer': 'eu_covered', minzoom: 12,
                ...only('eu-covered'), layout: {...visible(piste), 'line-join': 'round'},
                paint: {'line-color': estimateColor('g'), 'line-width': lineWidth(0.8), 'line-opacity': fade['eu-covered'][1],
                    'line-dasharray': [2, 1]},
            } as LayerSpecification] : []),
            {
                id: 'segments-dim', type: 'fill', source: 'segments', 'source-layer': 'segments',
                ...only('segments-dim'), layout: visible(piste),
                // Soft edges would lie twice where two sections or two tiles meet: thin white seams.
                paint: {'fill-color': '#f6f8fc', 'fill-opacity': segment === null ? 0 : 0.6, 'fill-antialias': false},
            },
            {
                id: 'segment-selected-casing', type: 'line', source: 'segments', 'source-layer': 'segments',
                ...only('segment-selected-casing'), layout: {...visible(piste), 'line-join': 'round'},
                paint: {'line-color': '#141a26', 'line-width': 5},
            },
            {
                id: 'segment-selected', type: 'line', source: 'segments', 'source-layer': 'segments',
                ...only('segment-selected'), layout: {...visible(piste), 'line-join': 'round'},
                paint: {'line-color': '#ffffff', 'line-width': 2},
            },
            ...tiltLayers(visible(piste)),
            ...(detail ? [{
                // The way people ski; an archive of an older build has no `arrows` layer and draws none.
                id: 'segment-way', type: 'symbol', source: 'segments', 'source-layer': 'arrows', minzoom: 15,
                ...only('segment-way'),
                layout: {...visible(piste), 'icon-image': wayImage(segment !== null || dimmed),
                    'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true,
                    'icon-ignore-placement': true},
            } as LayerSpecification] : []),
            {
                id: 'segment-way-selected', type: 'symbol', source: 'segments', 'source-layer': 'arrows', minzoom: 14,
                ...only('segment-way-selected'),
                layout: {...visible(piste), 'icon-image': ['concat', 'way-', WAY_SHAPE, '-selected'], 'icon-size': 1.4,
                    'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true,
                    'icon-ignore-placement': true},
            },
            {
                // Invisible, so a finger finds a segment anywhere inside it.
                id: 'segments-hit', type: 'fill', source: 'segments', 'source-layer': 'segments', ...only('segments-hit'),
                layout: visible(piste || sun),
                paint: {'fill-opacity': 0},
            },
        );
    }
    // Terrain-model estimates for the European runs: dashed, so they never pass for measured, and under
    // every measured layer. One line per run up to z12, then ~100 m pieces coloured by their own grade.
    const euLayers: LayerSpecification[] = m.europe ? [
        // The tapped run: a dark and a white band under its dashes, like the outline of a tapped slope section.
        // Nothing is tapped this way in the Studio. All dark bands first, or one would cut the other's white.
        ...(detail ? [] : [
            ['eu-selected-casing', 'eu_runs', '#141a26', 2.4], ['eu-covered-selected-casing', 'eu_covered', '#141a26', 2.4],
            ['eu-selected', 'eu_runs', '#ffffff', 1.8], ['eu-covered-selected', 'eu_covered', '#ffffff', 1.8],
        ] as [string, string, string, number][]).map(([id, from, color, width]): LayerSpecification => ({
            id, type: 'line', source: 'europe', 'source-layer': from, filter: estimateFilter(estimate),
            layout: {...visible(piste), 'line-join': 'round', 'line-cap': 'round'},
            paint: {'line-color': color, 'line-width': lineWidth(width)},
        })),
        {
            id: 'eu-runs', type: 'line', source: 'europe', 'source-layer': 'eu_runs', maxzoom: 12,
            layout: {...visible(piste), 'line-join': 'round'},
            paint: {'line-color': estimateColor('avg'), 'line-width': lineWidth(0.8), 'line-opacity': fade['eu-runs'][1],
                'line-dasharray': [2, 1]},
        },
        {
            id: 'eu-pieces', type: 'line', source: 'europe', 'source-layer': 'eu_pieces', minzoom: 12,
            layout: {...visible(piste), 'line-join': 'round'},
            paint: {'line-color': estimateColor('g'), 'line-width': lineWidth(0.8), 'line-opacity': fade['eu-pieces'][1],
                'line-dasharray': [2, 1]},
        },
        {
            // Invisible and wide, so a finger finds a run; in the Sun view too (see TAP_SECTION in recorded.ts).
            id: 'eu-runs-hit', type: 'line', source: 'europe', 'source-layer': 'eu_runs', layout: visible(piste || sun),
            paint: {'line-color': '#000000', 'line-opacity': 0, 'line-width': 18},
        },
        ...(detail ? [] : [{
            // The same where a section covers the run, for when the recordings are switched off.
            id: 'eu-covered-hit', type: 'line', source: 'europe', 'source-layer': 'eu_covered', layout: visible(piste || sun),
            paint: {'line-color': '#000000', 'line-opacity': 0, 'line-width': 18},
        } as LayerSpecification]),
    ] : [];
    const heatLayers: LayerSpecification[] = m.heat
        ? [{id: 'heat', type: 'raster', source: 'heat', layout: visible(heat), paint: {'raster-fade-duration': 0}}]
        : [];
    const [otherNames, circleNames] = resortNameLayers(light);
    const areas: LayerSpecification[] = [
        otherNames,
        {
            id: 'ski-areas-clusters', type: 'circle', source: 'ski-areas', filter: ['has', 'point_count'],
            paint: {'circle-color': '#0d4fb0', 'circle-radius': 18, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2,
                'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 1, TRACKS_FROM, 0]},
        },
        {
            id: 'ski-areas-count', type: 'symbol', source: 'ski-areas', filter: ['has', 'point_count'],
            layout: {'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Medium'], 'text-size': 14},
            paint: {'text-color': '#ffffff', 'text-opacity': ['interpolate', ['linear'], ['zoom'], 10, 1, TRACKS_FROM, 0]},
        },
        {
            id: 'ski-areas-points', type: 'circle', source: 'ski-areas', filter: ['!', ['has', 'point_count']],
            paint: {'circle-color': '#0d4fb0', 'circle-radius': 9, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5,
                'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, TRACKS_FROM, 0],
                'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, TRACKS_FROM, 0]},
        },
        circleNames,
    ];

    // The tapped or shown track again, above the other tracks and the slope section shading, so it never hides
    // behind them; both layers draw nothing without one.
    const shown: LayerSpecification[] = [
        {
            id: 'highlight-casing', type: 'line', source: 'tracks', 'source-layer': 'descents',
            filter: filters['highlight-casing'], layout: {...visible(piste), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': '#141a26', 'line-width': lineWidth(2.8), 'line-opacity': 0.85},
        },
        {
            id: 'highlight-piste', type: 'line', source: 'tracks', 'source-layer': 'pieces',
            filter: filters['highlight-piste'], layout: {...visible(piste), 'line-cap': 'round', 'line-join': 'round'},
            paint: {
                'line-color': PIECE_COLOR,
                'line-width': lineWidth(),
            },
        },
    ];
    // The lift lines go under every estimate and track, so a ridden lift keeps its dashes; the names go over them
    // all and under the basemap's labels, which win a place where both want it.
    const [liftLines, ...nameLabels] = m.europe ? nameLayers(names, light, namesDimmed(dimmed, highlight, segment), closed, lift) : [];
    // The ground would break a lift's line off at every slope it crosses: there it goes above the colours, dark
    // enough to read on them, and under the selected section's outline. The recorded rides (`pieces-lifts`) stay
    // behind the sections, like the runs.
    if (covers && liftLines) {
        surface.splice(surface.findIndex(l => l.id === 'segment-selected-casing'), 0,
            {...liftLines, paint: {...liftLines.paint, 'line-color': LIFT_NAME_COLOR,
                'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.8, 14, 1.5, 18, 3.5]}} as LayerSpecification);
    }
    // Snow over the closed slopes: above every colour, and under the outline of a picked section.
    if (m.europe && !detail) {
        const outline = surface.findIndex(l => l.id === 'segment-selected-casing');
        const {slopes, lift: lifts} = veilLayers(closed, estimate, piste, lineWidth(2), lift);
        surface.splice(outline < 0 ? surface.length : outline, 0, ...slopes);
        tracks.splice(tracks.findIndex(l => l.id === 'pieces-lifts') + 1, 0, lifts);
    }
    // The surface sits right after the piste lines and below the basemap labels.
    const at = tracks.findIndex(l => l.id === 'pieces-piste') + 1;
    tracks.splice(at, 0, neutral, ...surface, ...shown);
    tracks.push(...sunLayers);
    const switched = recordedVisibility(recorded, piste ? 'piste' : layer);
    const follow = (l: LayerSpecification): LayerSpecification =>
        l.id in switched ? {...l, layout: {...l.layout, visibility: switched[l.id]}} as LayerSpecification : l;

    return {
        version: 8,
        glyphs: `${TILES_BASE}/${m.glyphs}`,
        sprite: `${TILES_BASE}/${m.sprite}`,
        sources,
        layers: (m.basemaplow ? farAndNear : (l: LayerSpecification[]) => l)([...groundLayers.filter(l => l.type === 'background'), ...lowGround,
            ...groundLayers.filter(l => l.type !== 'background'), ...heatLayers,
            ...(liftLines && !covers ? [liftLines] : []), ...euLayers.map(follow), ...tracks.map(follow),
            // under the slope and lift names, which win a place where both want it, and over the basemap's sign of the same hut
            ...(m.huts ? [...places.flatMap(l => splitPlaces(l, huts)), hutLayer(huts, light)] : []), ...nameLabels, ...lowLabels,
            ...labels.filter(l => !places.includes(l)), ...areas]),
    };
}

// The sun layer's data and its light. The lines never change while the time slider moves: every step between two
// samples is a line of its own, and only its light (MapLibre's feature state) is set anew.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {FeatureCollection, LineString} from 'geojson'
import type {Forecast} from '../sun/forecast'
import type {SunBlock} from '../sun/format'
import {SHINE_STEPS, shineAt, toneAt} from '../sun/shine'
import type {SlotStore} from '../sun/slot'

/** The whole runs: outline, selection and taps. */
export const SUN_RUNS = 'sun';
/** The coloured steps along them. */
export const SUN_LIGHT = 'sun-light';

type Lines = FeatureCollection<LineString, {e: number}>;
export interface SunLines { runs: Lines; steps: Lines }

const NO_LINES: FeatureCollection = {type: 'FeatureCollection', features: []};

const made = new WeakMap<SunBlock, SunLines>();

/** `e` indexes block.edges. The step from sample i to i + 1 has the id i and takes the light of sample i. */
export function sunLines(block: SunBlock): SunLines {
    const kept = made.get(block);
    if (kept) return kept;
    const runs: Lines['features'] = [];
    const steps: Lines['features'] = [];
    const at = (i: number): [number, number] => [block.lon[i], block.lat[i]];
    block.edges.forEach((edge, e) => {
        if (edge.count < 2) return;
        const line: [number, number][] = [];
        for (let i = edge.start; i < edge.start + edge.count; i++) line.push(at(i));
        runs.push({type: 'Feature', properties: {e}, geometry: {type: 'LineString', coordinates: line}});
        for (let i = edge.start; i < edge.start + edge.count - 1; i++) {
            steps.push({type: 'Feature', id: i, properties: {e}, geometry: {type: 'LineString', coordinates: [at(i), at(i + 1)]}});
        }
    });
    const lines: SunLines = {runs: {type: 'FeatureCollection', features: runs}, steps: {type: 'FeatureCollection', features: steps}};
    made.set(block, lines);
    return lines;
}

export type LightMap = Pick<maplibregl.Map, 'getSource' | 'setFeatureState' | 'removeFeatureState' | 'on' | 'off'>;

/** Puts the block's runs on the map, or takes them off. */
export function drawSun(map: Pick<maplibregl.Map, 'getSource'>, block: SunBlock | null) {
    const lines = block && sunLines(block);
    (map.getSource(SUN_RUNS) as GeoJSONSource | undefined)?.setData(lines?.runs ?? NO_LINES);
    (map.getSource(SUN_LIGHT) as GeoJSONSource | undefined)?.setData(lines?.steps ?? NO_LINES);
}

/** Keeps the light of the block's runs at the slot's time, set at most once per frame. The answer ends it. */
export function lightSun(map: LightMap, block: SunBlock, forecast: Forecast | null, slot: SlotStore): () => void {
    const {steps} = sunLines(block);
    let shine: Uint8Array | undefined;
    // The light on the map: per step its shine and tone in one number, -1 before the first time.
    const shown = new Float32Array(block.lon.length).fill(-1);
    let frame = 0;

    const paint = () => {
        frame = 0;
        if (!map.getSource(SUN_LIGHT)) return;
        shine = shineAt(block, slot.get(), shine);
        const tone = toneAt(forecast, slot.get());
        for (const {id} of steps.features) {
            const i = id as number;
            // The clouds do not matter in full shade.
            const light = shine[i] === 0 ? 0 : shine[i] * 4 + tone;
            if (light === shown[i]) continue;
            shown[i] = light;
            map.setFeatureState({source: SUN_LIGHT, id: i}, {lit: shine[i] / SHINE_STEPS, tone});
        }
    };
    const fresh = () => {
        if (!map.getSource(SUN_LIGHT)) return;
        map.removeFeatureState({source: SUN_LIGHT}); // another block's
        shown.fill(-1);
        paint();
    };
    const later = () => { frame ||= requestAnimationFrame(paint); };

    fresh();
    map.on('style.load', fresh); // a style built anew has lost the light
    const end = slot.subscribe(later);
    return () => {
        end();
        map.off('style.load', fresh);
        cancelAnimationFrame(frame);
    };
}

/** The edge index of the first tapped sun feature, or null. */
export function pickEdge(features: {properties?: {e?: unknown} | null}[]): number | null {
    const e = features[0]?.properties?.e;
    return typeof e === 'number' ? e : null;
}

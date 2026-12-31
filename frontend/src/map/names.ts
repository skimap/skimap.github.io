// Slope and lift names, written along their lines from the `names` layer of europe.pmtiles (the contract is
// in tools/europe.py), and the choice of which to show. Tiles of a build without that layer draw nothing.
import type {ExpressionSpecification, LayerSpecification, SymbolLayerSpecification} from 'maplibre-gl'
import {LayerId, LIFT_LINE_COLOR, LIFT_NAME_COLOR, NAME_HALO_COLOR, RUN_NAME_COLOR} from '../legend'
import {faint} from './closed'

export interface NamesShown { runs: boolean; lifts: boolean }
export const NAMES_ON: NamesShown = {runs: true, lifts: true};
export const NAMES_STORAGE_KEY = 'skimap.names';

/** The stored choice; anything unreadable gives both on. */
export function storedNames(raw: string | null): NamesShown {
    try {
        const v = JSON.parse(raw ?? 'null') as Partial<NamesShown> | null;
        if (typeof v?.runs === 'boolean' && typeof v.lifts === 'boolean') return {runs: v.runs, lifts: v.lifts};
    } catch { /* not JSON */ }
    return NAMES_ON;
}

type NameLayerId = 'lift-lines' | 'run-names' | 'lift-names';

/** The views that draw names: piste and sun, not heat. */
export const drawsNames = (layer: LayerId) => layer !== 'heat';

/** `light`: the view draws names. The lift lines follow the lift names' switch. */
export function namesVisibility(shown: NamesShown, light: boolean): Record<NameLayerId, 'visible' | 'none'> {
    const visibility = (on: boolean) => on && light ? 'visible' as const : 'none' as const;
    return {'lift-lines': visibility(shown.lifts), 'run-names': visibility(shown.runs), 'lift-names': visibility(shown.lifts)};
}

/** Whether the names step back: a day is shown, a track is shown from a segment card, or a section is selected. */
export function namesDimmed(dimmed: boolean | undefined, highlight: number[], segment: string | null): boolean {
    return !!dimmed || highlight.length > 0 || segment !== null;
}

/** [paint property, opacity] per layer: faded while something else on the map is being looked at, and each of the
 *  `closed` lifts and slopes by itself. `lift`: the one whose card is open, which shows in full. */
export function namesPaint(dimmed: boolean, closed: string[] = [], lift: string | null = null): Record<NameLayerId, [string, number | ExpressionSpecification]> {
    const opacity = faint(dimmed ? 0.35 : 1, closed, lift);
    return {'lift-lines': ['line-opacity', opacity], 'run-names': ['text-opacity', opacity], 'lift-names': ['text-opacity', opacity]};
}

/** The three layers, bottom to top; see namesVisibility for `light`. */
export function nameLayers(shown: NamesShown, light: boolean, dimmed: boolean, closed: string[] = [], lift: string | null = null): LayerSpecification[] {
    const visibility = namesVisibility(shown, light);
    const paint = namesPaint(dimmed, closed, lift);
    const from = (kind: 'run' | 'lift') => ({source: 'europe', 'source-layer': 'names',
        filter: ['==', ['get', 'kind'], kind] as ['==', ['get', string], string]});
    const label = (id: 'run-names' | 'lift-names', kind: 'run' | 'lift', minzoom: number,
                   color: string): SymbolLayerSpecification => ({
        id, type: 'symbol', ...from(kind), minzoom,
        layout: {
            visibility: visibility[id], 'symbol-placement': 'line', 'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 12, 17, 14],
            'text-max-angle': 35, 'text-keep-upright': true,
        },
        paint: {'text-color': color, 'text-halo-color': NAME_HALO_COLOR, 'text-halo-width': 1.5,
            'text-opacity': paint[id][1]},
    });
    return [
        {
            id: 'lift-lines', type: 'line', ...from('lift'), minzoom: 13,
            layout: {visibility: visibility['lift-lines'], 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': LIFT_LINE_COLOR, 'line-opacity': paint['lift-lines'][1],
                'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.8, 14, 1, 18, 2.5]},
        },
        label('run-names', 'run', 14, RUN_NAME_COLOR),
        label('lift-names', 'lift', 13, LIFT_NAME_COLOR),
    ];
}

// Slope and lift names, written along their lines from the `names` layer of europe.pmtiles (the contract is
// in tools/europe.py), and the choice of which to show. Tiles of a build without that layer draw nothing.
import type {LayerSpecification, SymbolLayerSpecification} from 'maplibre-gl'
import {LIFT_LINE_COLOR, LIFT_NAME_COLOR, NAME_HALO_COLOR, RUN_NAME_COLOR} from '../legend'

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

/** [paint property, opacity] per layer: faded while something else on the map is being looked at. */
export function namesPaint(dimmed: boolean): Record<NameLayerId, [string, number]> {
    const opacity = dimmed ? 0.35 : 1;
    return {'lift-lines': ['line-opacity', opacity], 'run-names': ['text-opacity', opacity], 'lift-names': ['text-opacity', opacity]};
}

/** `light`: the view draws names (piste and sun, not heat). The lift lines follow the lift names' switch. */
export function nameLayers(shown: NamesShown, light: boolean, dimmed: boolean): LayerSpecification[] {
    const visibility = (on: boolean) => on && light ? 'visible' as const : 'none' as const;
    const paint = namesPaint(dimmed);
    const from = (kind: 'run' | 'lift') => ({source: 'europe', 'source-layer': 'names',
        filter: ['==', ['get', 'kind'], kind] as ['==', ['get', string], string]});
    const label = (id: 'run-names' | 'lift-names', kind: 'run' | 'lift', minzoom: number, on: boolean,
                   color: string): SymbolLayerSpecification => ({
        id, type: 'symbol', ...from(kind), minzoom,
        layout: {
            visibility: visibility(on), 'symbol-placement': 'line', 'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 12, 17, 14],
            'text-max-angle': 35, 'text-keep-upright': true,
        },
        paint: {'text-color': color, 'text-halo-color': NAME_HALO_COLOR, 'text-halo-width': 1.5,
            'text-opacity': paint[id][1]},
    });
    return [
        {
            id: 'lift-lines', type: 'line', ...from('lift'), minzoom: 13,
            layout: {visibility: visibility(shown.lifts), 'line-cap': 'round', 'line-join': 'round'},
            paint: {'line-color': LIFT_LINE_COLOR, 'line-opacity': paint['lift-lines'][1],
                'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.8, 14, 1, 18, 2.5]},
        },
        label('run-names', 'run', 14, shown.runs, RUN_NAME_COLOR),
        label('lift-names', 'lift', 13, shown.lifts, LIFT_NAME_COLOR),
    ];
}

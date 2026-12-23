// Colour key for the tile layers. Keep in sync with PISTE_LIMITS / PISTE_COLORS /
// HEAT_STOPS in ski_renderer/src/main.rs.
//
// Steepness follows the European piste colours (e.g. ÖNORM S 4611, DIN 32912):
// blue up to 25%, red 25-40%, black above 40%, each split into lighter and darker shades.
import type {StringKey} from './i18n'
import type {LightState} from './sun/light'

export interface LegendGroup {
    name: StringKey;
    items: { color: string; label: string }[];
}

export const PISTE_LEGEND: LegendGroup[] = [
    {
        name: 'group.blue',
        items: [
            {color: '#74b9f0', label: '< 10%'},
            {color: '#2f86e0', label: '10–18%'},
            {color: '#0d4fb0', label: '18–25%'},
        ],
    },
    {
        name: 'group.red',
        items: [
            {color: '#ef6f6c', label: '25–30%'},
            {color: '#d7262b', label: '30–35%'},
            {color: '#8e0f14', label: '35–40%'},
        ],
    },
    {
        name: 'group.black',
        items: [
            {color: '#4b4b4b', label: '40–50%'},
            {color: '#000000', label: '> 50%'},
        ],
    },
];

/** Upper bounds (%) of the steepness classes, as PISTE_LIMITS in the renderer. */
export const PISTE_LIMITS = [10, 18, 25, 30, 35, 40, 50];

/** The legend colour for a steepness in %. */
export function pisteColor(pct: number): string {
    const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
    const cls = PISTE_LIMITS.findIndex(limit => pct < limit);
    return colours[cls < 0 ? colours.length - 1 : cls];
}

export const LIFT_COLOR = '#6b7280';

/** Slope and lift names on the (always light) map: their ink and halo, and the thin line under a lift's name.
 *  The lift ink is LIFT_COLOR darkened, to stay above 4.5:1 on snow and ice. */
export const RUN_NAME_COLOR = '#141a26';
export const LIFT_NAME_COLOR = '#555c69';
export const NAME_HALO_COLOR = '#ffffff';
export const LIFT_LINE_COLOR = '#8b93a1';

/** An uphill stretch: neutral grey-blue. As RISE_COLOR in the renderer and RISE_RGB in tools/surface/colors.py. */
export const RISE_COLOR = '#9aa8bd';

/** The slope surfaces' contour lines, drawn dark on the (always light) map, and the key's ground for them. */
export const CONTOUR_COLOR = '#1f2735';
export const CONTOUR_KEY_GROUND = '#e8edf4';
/** Flat ground where slopes meet: pale snow that fades into the slopes (FLAT_RGB in tools/surface/colors.py), with
 *  small level dashes in slate. */
export const FLAT_COLOR = '#eef3f9';
export const FLAT_DASH_COLOR = '#64748b';
/** The thin-data stripes in the surface wash, as the key shows them. */
export const THIN_HATCH = 'repeating-linear-gradient(135deg, #fff 0 2px, #9fc4ee 2px 5px)';

export const HEAT_GRADIENT = 'linear-gradient(90deg, #3b0f70, #8c2981 30%, #de4968 55%, #fe9f6d 80%, #fcfdbf)';

export type LayerId = 'piste' | 'heat' | 'sun';

export const LAYER_LABELS: Record<LayerId, StringKey> = {
    piste: 'layer.piste',
    heat: 'layer.heat',
    sun: 'layer.sun',
};

/** Light on a run: in the sun, in thin sun behind cloud, in flat light, in shade. */
export const SUN_COLORS: Record<LightState, string> = {sun: '#f2a93b', dim: '#e8c98c', flat: '#9aa4b2', shade: '#2f5fa8'};

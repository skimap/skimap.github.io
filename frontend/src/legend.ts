// Colour key for the tile layers. Keep in sync with PISTE_LIMITS / PISTE_COLORS /
// HEAT_STOPS in ski_renderer/src/main.rs.
//
// Steepness follows the European piste colours (e.g. ÖNORM S 4611, DIN 32912):
// blue up to 25%, red 25-40%, black above 40%, each split into lighter and darker shades.

export interface LegendGroup {
    name: string;
    items: { color: string; label: string }[];
}

export const PISTE_LEGEND: LegendGroup[] = [
    {
        name: 'Kék (könnyű)',
        items: [
            {color: '#74b9f0', label: '< 10%'},
            {color: '#2f86e0', label: '10–18%'},
            {color: '#0d4fb0', label: '18–25%'},
        ],
    },
    {
        name: 'Piros (közepes)',
        items: [
            {color: '#ef6f6c', label: '25–30%'},
            {color: '#d7262b', label: '30–35%'},
            {color: '#8e0f14', label: '35–40%'},
        ],
    },
    {
        name: 'Fekete (nehéz)',
        items: [
            {color: '#4b4b4b', label: '40–50%'},
            {color: '#000000', label: '> 50%'},
        ],
    },
];

export const LIFT_LEGEND = {color: '#6b7280', label: 'Felvonó / emelkedő'};

export const HEAT_GRADIENT = 'linear-gradient(90deg, #3b0f70, #8c2981 30%, #de4968 55%, #fe9f6d 80%, #fcfdbf)';

export type LayerId = 'piste' | 'heat';

export const LAYER_LABELS: Record<LayerId, string> = {
    piste: 'Meredekség',
    heat: 'Hőtérkép',
};

// The names of the ski areas on the zoomed-out map: next to the circle of a recorded one, alone and smaller for
// the others. They go when the circles go, before the slope and lift names (map/names.ts) come.
import type {FeatureCollection, Point} from 'geojson'
import type {SymbolLayerSpecification} from 'maplibre-gl'
import {NAME_HALO_COLOR} from '../legend'

export interface NamedPlace {
    name: string;
    /** [lat, lon] */
    at: [number, number];
    /** A lift pass over many ski areas: its name belongs to no one place, so it is not written. */
    pass?: true;
}

/** The zooms that write the names of the areas without a circle: from the first one that draws their slopes. */
export const OTHER_NAMES_FROM = 9
/** From this zoom on the circles (style.ts) and all the names have faded out. */
export const NAMES_END = 13

/** OpenSkiData joins the names of an area in several languages with commas: the first in Latin letters, else the first. */
export function shortName(name: string): string {
    const all = name.split(/,(?![^(]*\))/).map(n => n.trim()).filter(Boolean)
    return all.find(n => /\p{Script=Latin}/u.test(n)) ?? all[0] ?? name
}

export function areaFeatures(places: NamedPlace[]): FeatureCollection<Point, {label?: string}> {
    return {
        type: 'FeatureCollection',
        features: places.map(({name, at: [lat, lon], pass}) => ({
            type: 'Feature', properties: pass ? {} : {label: shortName(name)}, geometry: {type: 'Point', coordinates: [lon, lat]},
        })),
    }
}

/** The names of the other areas, then those of the circles. Where two want one place, the later layer has it.
 *  `light`: the view has the light map under it. */
export function resortNameLayers(light: boolean): [SymbolLayerSpecification, SymbolLayerSpecification] {
    const paint = (color: string): SymbolLayerSpecification['paint'] => ({
        'text-color': light ? color : '#ffffff', 'text-halo-color': light ? NAME_HALO_COLOR : '#141a26', 'text-halo-width': 1.5,
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 1, NAMES_END, 0],
    })
    return [
        {
            id: 'resort-names', type: 'symbol', source: 'resort-names', minzoom: OTHER_NAMES_FROM, maxzoom: NAMES_END,
            layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 11.5, 'text-max-width': 8},
            paint: paint('#3d5a8a'),
        },
        {
            id: 'ski-areas-names', type: 'symbol', source: 'ski-areas', maxzoom: NAMES_END,
            filter: ['all', ['!', ['has', 'point_count']], ['has', 'label']],
            layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-max-width': 8,
                'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1, 'text-justify': 'auto'},
            paint: paint('#0d4fb0'),
        },
    ]
}

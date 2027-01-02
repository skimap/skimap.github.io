// The lines that today's reports call closed, drawn faint: snow over the slopes, and thin lift lines and names. What
// nobody reports on stays as it is.
import type {ExpressionSpecification, FilterSpecification, LineLayerSpecification} from 'maplibre-gl'
import {ID_LENGTH} from '../status/status'

export const CLOSED_STORAGE_KEY = 'skimap.closed'
/** The stored choice; on unless it was switched off. */
export const storedClosed = (raw: string | null): boolean => raw !== 'off'
export const closedValue = (on: boolean): string => on ? 'on' : 'off'

const SNOW = '#f6f8fb'
const FAINT = 0.3
/** The tiles have the stretches under the recorded sections from this zoom on. */
const FROM = 12
const LIFTS_FROM = 13

const line: ExpressionSpecification = ['slice', ['to-string', ['get', 'id']], 0, ID_LENGTH]
const isClosed = (closed: string[]): ExpressionSpecification => ['in', line, ['literal', closed]]

/** `full` where nothing is closed there, less for a closed lift or slope. The `picked` one shows as it is. */
export function faint(full: number, closed: string[], picked: string | null = null): number | ExpressionSpecification {
    const mine: [ExpressionSpecification, number][] = picked === null ? [] : [[['==', line, picked.slice(0, ID_LENGTH)], 1]]
    const cases = [...mine, ...(closed.length ? [[isClosed(closed), full * FAINT] as const] : [])].flat()
    return cases.length ? ['case', ...cases, full] as unknown as ExpressionSpecification : full
}

/** The lines to lay snow over, by layer: the closed slopes and lifts. The picked slope and `lift` are left out, so that they show. */
export function veilFilters(closed: string[], picked: string | null, lift: string | null = null): Record<'closed-runs' | 'closed-covered' | 'closed-lifts', FilterSpecification> {
    const only = (...more: ExpressionSpecification[]) => (closed.length ? ['all', isClosed(closed), ...more] : ['boolean', false]) as FilterSpecification
    const but = (id: string | null): ExpressionSpecification[] => id === null ? [] : [['!=', line, id.slice(0, ID_LENGTH)]]
    const slopes = only(...but(picked))
    return {'closed-runs': slopes, 'closed-covered': slopes, 'closed-lifts': only(['==', ['get', 'kind'], 'lift'], ...but(lift))}
}

/** About 40 m on the ground. */
const SLOPE_WIDTH: ExpressionSpecification = ['interpolate', ['exponential', 2], ['zoom'], 12, 5, 14, 12, 18, 192]

/** The snow: `slopes` go above the colours of the slopes, `lift` above the recorded rides, `liftWidth` wide, and under the
 *  slopes. */
export function veilLayers(closed: string[], picked: string | null, shown: boolean, liftWidth: ExpressionSpecification, pickedLift: string | null = null) {
    const filters = veilFilters(closed, picked, pickedLift)
    const veil = (id: keyof typeof filters, layer: string, minzoom: number, width: ExpressionSpecification): LineLayerSpecification => ({
        id, type: 'line', source: 'europe', 'source-layer': layer, minzoom, filter: filters[id],
        layout: {visibility: shown ? 'visible' : 'none', 'line-join': 'round'},
        paint: {'line-color': SNOW, 'line-opacity': 0.7, 'line-width': width},
    })
    return {slopes: [veil('closed-runs', 'eu_runs', FROM, SLOPE_WIDTH), veil('closed-covered', 'eu_covered', FROM, SLOPE_WIDTH)],
        lift: veil('closed-lifts', 'names', LIFTS_FROM, liftWidth)}
}

// The switch for everything drawn from recordings: the tracks and the slope sections. Off, the Steepness view
// shows the official runs alone, dashed, also where a section covers them (`eu_covered` of europe.pmtiles, see
// tools/europe.py).
import type {LayerId} from '../legend'

export const RECORDED_STORAGE_KEY = 'skimap.recorded';

/** The stored choice; on unless it was switched off. */
export const storedRecorded = (raw: string | null): boolean => raw !== 'off';
export const recordedValue = (on: boolean): string => on ? 'on' : 'off';

/** Drawn from recordings in the Steepness view alone. What marks one picked track or section (`highlight-*`,
 *  `segment-selected*`) is not here: it draws nothing until something is picked, and then it has to show. */
const PISTE_ONLY = ['pieces-piste', 'descents-hit', 'segment-ground', 'surface-wash', 'segment-grade', 'segment-flat',
    'surface-contours', 'segment-breaks', 'segments-dim', 'segment-way'];
/** The Sun view draws these too, and the switch is not for that view. */
const ALSO_SUN = ['pieces-casing', 'pieces-lifts'];
/** The mark of a tapped run where a section covers it. */
const COVERED = ['eu-covered-selected-casing', 'eu-covered-selected'];
/** What a tap asks. The Sun view asks for the slope under a run too, to say the same about its snow as the slope's card. The
 *  sections are not in the tiles of the smaller zooms, so it asks for the runs they cover as well, which name them. */
const TAP_SECTION = ['segments-hit'], TAP_COVERED = ['eu-covered-hit'];

/** The visibility of every layer the switch changes, in the view `layer`. */
export function recordedVisibility(recorded: boolean, layer: LayerId): Record<string, 'visible' | 'none'> {
    const piste = layer === 'piste', sun = layer === 'sun';
    const all = (ids: string[], on: boolean) => ids.map(id => [id, on ? 'visible' : 'none'] as const);
    return Object.fromEntries([
        ...all(PISTE_ONLY, piste && recorded),
        ...all(ALSO_SUN, sun || (piste && recorded)),
        ...all(COVERED, piste && !recorded),
        ...all(TAP_SECTION, (piste || sun) && recorded),
        ...all(TAP_COVERED, sun || (piste && !recorded)),
    ]);
}

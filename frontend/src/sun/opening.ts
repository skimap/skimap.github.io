// Which day and time the Sun view shows when it opens.
import {DAY_END, DAY_START, MORNING, addDays, localParts, localToDate, type Slot} from './clock'
import {sunPosition} from './position'

export interface Place { lat: number; lon: number; tz: string }

const NOON = 720;

export function sunDown(at: Date, p: Place): boolean {
    return sunPosition(at, p.lat, p.lon).elevation <= 0;
}

/** Skiing is over there for the day: the sun has set, or it is past the slider's end. */
export function isEvening(at: Date, p: Place): boolean {
    const {ymd, minutes} = localParts(at, p.tz);
    if (minutes > DAY_END) return true;
    // Where the sun does not rise in midwinter, only the hour counts.
    return minutes > NOON && sunDown(at, p) && !sunDown(localToDate(p.tz, ymd, NOON), p);
}

/** The present time there; in the evening the next morning, and before the slider's start its start. */
export function openingSlot(at: Date, p: Place): Slot {
    const {ymd, minutes} = localParts(at, p.tz);
    if (isEvening(at, p)) return {ymd: addDays(ymd, 1), minutes: MORNING};
    return {ymd, minutes: Math.max(minutes, DAY_START)};
}

/** The time shown before, and when it was set. */
export interface Kept { slot: Slot; at: Date }

/** The time shown for an area. The one before stays unless its day has passed, or the view opens (`opening`) in the
 *  evening on a time of today that was set before the evening. */
export function nextSlot(kept: Kept | null, at: Date, p: Place, opening: boolean): Slot {
    const today = localParts(at, p.tz).ymd;
    if (!kept || kept.slot.ymd < today) return openingSlot(at, p);
    const leftOver = opening && kept.slot.ymd === today && isEvening(at, p) && !isEvening(kept.at, p);
    return leftOver ? openingSlot(at, p) : kept.slot;
}

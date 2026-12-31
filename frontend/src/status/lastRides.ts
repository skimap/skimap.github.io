// When each lift of the map has its last ride today, where a resort's list says so (status.ts, Ties.hours).
import {hoursToday, type ResortStatus} from './status'

/** A lift that stops before noon is a hole in the list: some have 00:00. */
const NOON = 12 * 3600

/** Line of the map -> seconds of the day; the earlier one where two lists differ. */
export function lastRides(all: Iterable<ResortStatus>, now: Date): Map<string, number> {
    const out = new Map<string, number>()
    for (const {ties, report} of all) for (const [name, h] of Object.entries(ties.hours)) {
        const m = /–(\d\d?):(\d\d)$/.exec(hoursToday(h, report.at, now) ?? '')
        const at = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : 0
        if (at >= NOON) for (const line of Object.prototype.hasOwnProperty.call(ties.lifts, name) ? ties.lifts[name] : []) out.set(line, Math.min(at, out.get(line) ?? Infinity))
    }
    return out
}

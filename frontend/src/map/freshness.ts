// How recent a slope section's recordings are, by the winter only: visitors' days have no date.
// A winter is named by the year it ends in, as `season` in descents.json.
import type {DescentStats} from './descents'

const OLD_AFTER = 3

/** The latest winter among these descents; null when none of them has a season (missing or 0). */
export function lastWinter(ids: number[], stats: DescentStats[]): number | null {
    const wanted = new Set(ids)
    let last = 0
    for (const s of stats) if (wanted.has(s.id) && s.season && s.season > last) last = s.season
    return last || null
}

/** 2027 is "2026/27". */
export const winterName = (year: number): string => `${year - 1}/${String(year % 100).padStart(2, '0')}`

/** More than 3 winters before the current one; a new winter starts on 1 September. */
export function isOld(year: number, now: Date): boolean {
    const current = now.getFullYear() + (now.getMonth() >= 8 ? 1 : 0)
    return current - year > OLD_AFTER
}

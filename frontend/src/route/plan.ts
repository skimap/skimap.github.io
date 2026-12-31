// When a planned way starts. In the evening the lifts of "leaving now" would all be after closing, which helps nobody:
// a way with lifts is then planned for the next morning, and the screen says so.

/** Before this no lift is expected to run, and this is when the next morning's way starts. */
const FIRST_LIFTS = '08:00', MORNING = '09:00'
/** A chosen time this long past is still today's, in ms. */
const JUST_PAST_MS = 3_600_000

export interface Departure { at: Date; why: 'now' | 'chosen' | 'stopped' }

/** "09:05" */
export const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const on = (day: Date, time: string, daysLater = 0) => {
    const [h, m] = time.split(':').map(Number)
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + daysLater, h, m)
}

/** `leave`: the time the person chose, "HH:MM", or null. `close`: when the lifts close. `lifts`: the way has some. */
export function departure(now: Date, o: {leave: string | null; close: string; lifts: boolean}): Departure {
    if (o.leave) {
        const today = on(now, o.leave)
        return {at: today.getTime() < now.getTime() - JUST_PAST_MS ? on(now, o.leave, 1) : today, why: 'chosen'}
    }
    if (!o.lifts) return {at: now, why: 'now'}
    if (clock(now) < FIRST_LIFTS) return {at: on(now, MORNING), why: 'stopped'}
    if (clock(now) >= o.close) return {at: on(now, MORNING, 1), why: 'stopped'}
    return {at: now, why: 'now'}
}

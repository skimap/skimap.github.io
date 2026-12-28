// What the cards say about a report. The time is part of every sentence: a report is hours old, not live.
import {countKey, format, type Lang, type StringKey} from '../i18n'
import {ageOf, type Count, type Report} from './status'

type T = (k: StringKey) => string

/** "2026-12-26" as a day in the phone's words. */
const dayText = (ymd: string, lang: Lang) =>
    new Intl.DateTimeFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {month: 'long', day: 'numeric', timeZone: 'UTC'}).format(new Date(`${ymd}T00:00:00Z`))

const first = (s: string, up: boolean) => s && (up ? s[0].toUpperCase() : s[0].toLowerCase()) + s.slice(1)

/** "Open, as of 13:40", "Yesterday at 13:40: open": null where the report is too old. */
function dated(what: string, at: string, now: Date, t: T, lang: Lang): string | null {
    const a = ageOf(at, now)
    if (!a) return null
    const key = {today: 'status.today', yesterday: 'status.yesterday', older: 'status.older'} as const
    return format(t(key[a.age]), {what: a.age === 'today' ? what : first(what, false), time: a.time, date: first(dayText(a.day, lang), true)})
}

const part = (n: Count | null, one: StringKey, many: StringKey, t: T) => n ? [format(t(countKey(n[1], one, many)), {n: n[0], all: n[1]})] : []

/** The line about a whole resort: null where nothing is known. */
export function resortLine(r: Report, now: Date, t: T, lang: Lang): string | null {
    if (r.open === null) return null
    if (r.open === 'closed') return dated(t('status.closed'), r.at, now, t, lang)
    const counts = [...part(r.lifts, 'status.liftsOne', 'status.lifts', t), ...part(r.slopes, 'status.slopesOne', 'status.slopes', t)]
    return dated(counts.length ? format(t('status.openCount'), {what: counts.join(t('status.and'))}) : t('status.open'), r.at, now, t, lang)
}

export const STATE_KEY = {o: 'status.open', c: 'status.closed', p: 'status.prep', u: 'status.unknown'} as const satisfies Record<string, StringKey>

/** The line on the card of one slope. */
export const slopeLine = (s: {state: 'o' | 'c' | 'p'; at: string}, now: Date, t: T, lang: Lang): string | null =>
    dated(t(STATE_KEY[s.state]), s.at, now, t, lang)

/** The heading of the list of lifts or slopes: with the day where that is not today, as the list is longer than the screen. */
export function listTitle(what: string, at: string, now: Date, t: T, lang: Lang): string {
    const a = ageOf(at, now)
    return !a || a.age === 'today' ? what : format(t(a.age === 'yesterday' ? 'status.listYesterday' : 'status.listOlder'), {what, time: a.time, date: dayText(a.day, lang)})
}

// The opening hours of OpenStreetMap ("Dec-Apr: Mo-Su 09:00-16:30; Tu off", wiki.openstreetmap.org/wiki/Key:opening_hours)
// in the words of the app. The notation can say far more than a hut needs: what is not all days, months, dates and
// times is left out, because a half-read line would be wrong.
import type {Lang} from '../i18n'

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WORDS: Record<Lang, Record<string, string>> = {
    hu: {off: 'zárva', closed: 'zárva', open: 'nyitva', PH: 'ünnepnap', SH: 'iskolai szünet', always: 'mindig nyitva'},
    en: {off: 'closed', closed: 'closed', open: 'open', PH: 'public holidays', SH: 'school holidays', always: 'always open'},
}
const RULE = /^(?:[A-Za-z]+|\d{1,2}:\d\d|\d{1,2}|[ ,:+-])+$/

const wordOf = (w: string, lang: Lang): string | null => {
    const name = (options: Intl.DateTimeFormatOptions, day: Date) => new Intl.DateTimeFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {...options, timeZone: 'UTC'}).format(day)
    const day = DAYS.indexOf(w), month = MONTHS.indexOf(w)
    if (day >= 0) return name({weekday: 'short'}, new Date(Date.UTC(2024, 0, 1 + day))) // a Monday
    if (month >= 0) return name({month: 'short'}, new Date(Date.UTC(2024, month, 1)))
    const known = /^(off|closed|open)$/i.test(w) ? w.toLowerCase() : w // "Mo Off" is met too
    return Object.prototype.hasOwnProperty.call(WORDS[lang], known) && known !== 'always' ? WORDS[lang][known] : null
}

/** One line for each rule; null when any part of it is not understood. */
export function hoursText(osm: string, lang: Lang): string[] | null {
    const out: string[] = []
    for (const rule of osm.split(';').map(r => r.trim()).filter(Boolean)) {
        if (rule === '24/7') { out.push(WORDS[lang].always); continue }
        if (!RULE.test(rule)) return null
        let known = true
        const line = rule.replace(/[A-Za-z]+/g, w => {
            const word = wordOf(w, lang)
            if (word === null) known = false
            return word ?? w
        })
        if (!known) return null
        // "Dec-Apr: Mo-Su 09:00-17:00" and "10:00-14:00,17:00-22:00"
        out.push(line.replace(/\s*-\s*/g, '–').replace(/\s*,\s*/g, ', ').replace(/([^\d\s]):\s*/g, '$1: ').replace(/\s+/g, ' ').trim())
    }
    return out.length ? [...new Set(out)].map(l => l[0].toUpperCase() + l.slice(1)) : null
}

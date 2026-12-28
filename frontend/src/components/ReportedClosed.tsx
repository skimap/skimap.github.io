import {useState} from 'react'
import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import type {Reported} from '../route/reported'
import {slopeLine} from '../status/words'
import {Button} from '../ui/Button'

/** What the route window knows about the reports of today. */
export interface RouteReports {
    /** Left out, though the way would go over it. */
    out: Reported[]
    /** On the shown way, for want of another one. */
    on: Reported[]
    /** On the shown way, and marked open by the person. */
    mine: Reported[]
    now: Date
    onMark: (r: Reported, open: boolean) => void
}

const SHOWN = 3

/** The lifts and slopes that are reported closed, each with a button for who sees that it is open. */
export default function ReportedClosed({lang, reports: {out, on, mine, now, onMark}, nameOf}: {lang: Lang; reports: RouteReports; nameOf: (r: Reported) => string}) {
    const t = (k: StringKey) => STRINGS[lang][k]
    const [all, setAll] = useState(false)
    const closed = on.length ? on : out
    if (!closed.length && !mine.length) return null
    const row = (r: Reported, open: boolean) => (
        <li key={r.lines[0]} className="flex items-center gap-2 min-h-[56px] pl-4 pr-1 py-1">
            <span className="flex-1 min-w-0">
                <span className="block text-body leading-tight line-clamp-2 [overflow-wrap:anywhere]">{nameOf(r)}</span>
                <span className="block text-subhead text-ink-2 tabular-nums">{open ? t('route.markedOpen') : slopeLine({state: 'c', at: r.at}, now, t, lang)}</span>
            </span>
            <Button variant="plain" small className="shrink-0 !px-3" aria-label={`${nameOf(r)}: ${t(open ? 'route.undoOpen' : 'route.itIsOpen')}`}
                    onClick={() => onMark(r, !open)}>{t(open ? 'route.undoOpen' : 'route.itIsOpen')}</Button>
        </li>
    )
    const shown = all ? closed : closed.slice(0, SHOWN)
    return (
        <div data-testid="route-reports" className="mt-3 bg-surface-2 rounded-tile overflow-hidden">
            {closed.length > 0 && <p className={`m-0 px-4 pt-3 pb-1 text-subhead font-semibold ${on.length ? 'text-danger' : 'text-ink-2'}`}
                                     role={on.length ? 'alert' : undefined}>{t(on.length ? 'route.shutOnly' : 'route.shutOut')}</p>}
            <ul className="list-none m-0 p-0 divide-y divide-separator">
                {shown.map(r => row(r, false))}
                {mine.map(r => row(r, true))}
            </ul>
            {closed.length > shown.length && <button type="button" onClick={() => setAll(true)}
                className="w-full min-h-[44px] px-4 border-t border-separator text-left text-subhead font-semibold text-accent-text active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                {format(t('route.shutMore'), {n: closed.length - shown.length})}</button>}
        </div>
    )
}

import {useId, useState} from 'react'
import type {DayStop} from '../day/client'
import {stopRows, stopsLine} from '../day/stops'
import {useLang} from '../i18n'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'

/** Waits and hut visits of the day: a line, and in it each of them. `undefined`: on their way. The line has room for two
 *  from the start, because the track is fitted above the card before they come. */
export default function DayStops({stops}: {stops: DayStop[] | undefined}) {
    const {t, lang} = useLang();
    const [open, setOpen] = useState(false);
    const list = useId();
    return (
        <section data-testid="day-stops" aria-busy={!stops} className="bg-surface-2 rounded-tile overflow-hidden mb-3">
            <button type="button" aria-expanded={open && !!stops} aria-controls={list} disabled={!stops} onClick={() => setOpen(!open)}
                    className="w-full min-h-[84px] flex items-center gap-3 px-3 py-2.5 text-left active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                <span className="flex-1 min-w-0">
                    <span className="block text-subhead text-ink-2">{t('day.stops.title')}</span>
                    <span className="block text-callout font-semibold text-ink tabular-nums">{stops ? stopsLine(stops, lang) : '–'}</span>
                </span>
                {stops && <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>}
            </button>
            {stops && <Fold open={open} id={list} className="border-t border-separator">
                <ul className="list-none m-0 p-0 divide-y divide-separator">
                    {stopRows(stops, lang).map((r, i) => (
                        <li key={i} className="flex items-center gap-3 px-3 py-2 min-h-[44px]">
                            <span className="flex-1 min-w-0">
                                <span className="block break-words text-body text-ink">{r.label}</span>
                                {r.about && <span className="block text-footnote text-ink-2 tabular-nums">{r.about}</span>}
                            </span>
                            <span className="shrink-0 text-body text-ink-2 tabular-nums">{r.value}</span>
                        </li>
                    ))}
                </ul>
                <p className="m-0 px-3 py-2.5 border-t border-separator text-footnote text-ink-2">{t('day.stops.note')}</p>
            </Fold>}
        </section>
    );
}

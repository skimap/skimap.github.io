import {type Lang, type StringKey, useLang} from '../i18n'
import type {OwnStatus} from '../status/corrections'
import {closedAt, ID_LENGTH, type ResortStatus as Known, stateOf} from '../status/status'
import {slopeLine} from '../status/words'
import {Button} from '../ui/Button'

/** What the cards need of useStatus. */
export interface CardStatus { all: Known[]; now: Date; own?: OwnStatus }

/** What the types of lifts are called. */
export const LIFT: Partial<Record<string, StringKey>> = {
    gondola: 'status.lift.gondola', cable_car: 'status.lift.cable_car', chairlift: 'status.lift.chairlift',
    drag_lift: 'status.lift.drag_lift', carpet: 'status.lift.carpet', funicular: 'status.lift.funicular',
}
/** The line on a slope's card: open or closed, and when that was reported. `lines`: its ids on the map. `own`: the person can
 *  say that it is open although today's report calls it closed. */
export function StatusNote({lines, status, now, own}: {lines: string[]; status: Known[]; now: Date; own?: OwnStatus}) {
    const {t, lang}: {t: (k: StringKey) => string; lang: Lang} = useLang()
    const state = stateOf(lines, status, now)
    const line = state && slopeLine(state, now, t, lang)
    if (!line) return null
    const closed = own ? closedAt(status, now) : null
    const its = [...new Set(lines.map(l => l.slice(0, ID_LENGTH)))].filter(l => closed?.has(l))
    const open = its.length > 0 && its.every(l => own?.open.has(l))
    return (
        <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
                <p className="m-0 text-callout font-semibold tabular-nums" data-testid="slope-status">{line}</p>
                {open && <p className="m-0 text-subhead text-ink-2">{t('route.markedOpen')}</p>}
            </div>
            {own && its.length > 0 && <Button variant="secondary" small className="shrink-0" onClick={() => own.mark(its, !open)}>{t(open ? 'route.undoOpen' : 'route.itIsOpen')}</Button>}
        </div>
    )
}

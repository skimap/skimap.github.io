import {useId, useState} from 'react'
import {type Lang, type StringKey, useLang} from '../i18n'
import {GRADE_COLORS} from '../map/segments'
import type {OwnStatus} from '../status/corrections'
import {ageOf, closedAt, hoursToday, ID_LENGTH, type ResortStatus as Known, stateOf, type Thing} from '../status/status'
import {listTitle, resortLine, slopeLine, STATE_KEY} from '../status/words'
import {Button} from '../ui/Button'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'

/** What the cards need of useStatus. */
export interface CardStatus { all: Known[]; now: Date; own?: OwnStatus }

/** What the types of lifts are called. */
export const LIFT: Partial<Record<string, StringKey>> = {
    gondola: 'status.lift.gondola', cable_car: 'status.lift.cable_car', chairlift: 'status.lift.chairlift',
    drag_lift: 'status.lift.drag_lift', carpet: 'status.lift.carpet', funicular: 'status.lift.funicular',
}
const GRADE: Partial<Record<string, 0 | 1 | 2>> = {easy: 0, intermediate: 1, difficult: 2}
const LINK = 'text-accent-text underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text'

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

function Row({x, about, grade}: {x: Thing; about?: string; grade?: 0 | 1 | 2}) {
    const {t} = useLang()
    return (
        <li className="flex items-center gap-3 px-4 py-2 min-h-[40px]" data-testid={`status-${x.state}`}>
            {grade !== undefined && <i aria-hidden="true" className="shrink-0 w-3.5 h-3.5 rounded-full shadow-[0_0_0_1px_var(--separator)]" style={{background: GRADE_COLORS[grade]}}/>}
            <span className="flex-1 min-w-0">
                <span className={`block break-words text-body ${x.state === 'o' ? 'text-ink' : 'text-ink-2'}`}>{x.name}</span>
                {about && <span className="block text-footnote text-ink-2 tabular-nums">{about}</span>}
            </span>
            <span className={`shrink-0 text-subhead ${x.state === 'o' ? 'font-semibold text-ink' : 'text-ink-2'}`}>{t(STATE_KEY[x.state])}</span>
        </li>
    )
}

function Rows({title, children}: {title: string; children: React.ReactNode}) {
    return <>
        <h4 className="m-0 px-4 pt-3 pb-1 text-footnote font-semibold text-ink-2">{title}</h4>
        <ul className="list-none m-0 p-0 divide-y divide-separator">{children}</ul>
    </>
}

/** One resort: what is open there, and in a row that opens each lift and slope. */
function One({s, named, now}: {s: Known; named: boolean; now: Date}) {
    const {t, lang} = useLang()
    const [open, setOpen] = useState(false)
    const list = useId()
    const {ties, report} = s
    const line = resortLine(report, now, t, lang)
    if (line === null) return null
    const some = report.l.length + report.r.length > 0
    const words = (
        <span className="flex-1 min-w-0">
            {named && <span className="block text-footnote text-ink-2">{ties.name}</span>}
            <span className="block text-callout font-semibold text-ink tabular-nums">{line}</span>
        </span>
    )
    return (
        <div>
            {some ? <button type="button" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)}
                            className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2.5 text-left active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                {words}
                <span className={`shrink-0 text-ink-3 turns flex items-center ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
            </button> : <p className="m-0 px-4 py-2.5 flex">{words}</p>}
            <Fold open={open} id={list} className="border-t border-separator">
                {report.l.length > 0 && <Rows title={listTitle(t('status.liftList'), report.at, now, t, lang)}>
                    {report.l.map((x, i) => {
                        const kind = LIFT[x.kind], hours = x.state === 'c' ? null : hoursToday(ties.hours[x.name], report.at, now)
                        return <Row key={i} x={x} about={[kind && t(kind), hours].filter(Boolean).join(' · ')}/>
                    })}
                </Rows>}
                {report.r.length > 0 && <Rows title={listTitle(t('status.slopeList'), report.at, now, t, lang)}>
                    {report.r.map((x, i) => <Row key={i} x={x} grade={GRADE[x.kind]}/>)}
                </Rows>}
            </Fold>
            {ties.site && <a href={ties.site} target="_blank" rel="noopener" className={`${LINK} flex items-center min-h-[44px] px-4 border-t border-separator text-subhead`}>{t('status.site')}</a>}
        </div>
    )
}

/** What is open at a ski area by the last reports of its resorts; nothing where there is no report we can use. */
export default function ResortStatus({known, now}: {known: Known[] | undefined; now: Date}) {
    const {t} = useLang()
    const shown = (known ?? []).filter(s => s.report.open !== null && ageOf(s.report.at, now) !== null)
    const pages = [...new Map(shown.flatMap(s => s.report.credit).map(url => [host(url), url])).entries()]
    // It comes after the card: it unfolds instead of pushing the rest down.
    return <Fold open={shown.length > 0}>
        <section data-testid="resort-status">
            <div className="bg-surface-2 rounded-tile overflow-hidden divide-y divide-separator">
                {shown.map(s => <One key={s.ties.key} s={s} named={shown.length > 1} now={now}/>)}
            </div>
            <p className="m-0 mt-1.5 px-4 text-footnote text-ink-2 break-words">
                {t('status.source')} <a href="https://liftradar.eu/" target="_blank" rel="noopener" className={LINK}>LiftRadar</a>
                {pages.map(([name, url]) => <span key={name}>, <a href={url} target="_blank" rel="noopener" className={LINK}>{name}</a></span>)}
            </p>
        </section>
    </Fold>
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

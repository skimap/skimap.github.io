// The lifts and slopes of a ski area as the signs that stand beside them, in two tiles that are closed until tapped.
import {Fragment, useId, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {countKey, format, type StringKey, useLang} from '../i18n'
import {pisteColor} from '../legend'
import {runTitle} from '../map/runTitle'
import {GRADE_COLORS} from '../map/segments'
import {isSteeper, type Lift, LIFT_KINDS, type LiftKind, liftsOf, openOf, type Slope, slopesOf} from '../resort/signs'
import type {Resort, ResortRun} from '../resort/resorts'
import {ageOf, type ResortStatus as Known, type State} from '../status/status'
import {listTitle, reportedLine, resortLine, STATE_KEY} from '../status/words'
import {Button} from '../ui/Button'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'
import {radioKeys, radioTab} from '../ui/radioKeys'
import {SWATCH_RING} from '../ui/StatTile'
import {currentTextScale} from '../ui/textScale'
import {useMark} from '../ui/useMark'
import {LIFT} from './StatusNote'

/** What the signs lead to. */
export interface SignActions {
    onRun: (run: ResortRun) => void;
    /** A place on the map ([lon, lat]): of a slope without a card. */
    onSpot?: (c: [number, number]) => void;
    /** `line`: the beginning of its id. */
    onLift?: (lift: {line: string; name: string; at: [number, number]}) => void;
}

type Board = 'lifts' | 'slopes'
interface Left { open?: boolean; tab?: string; sel?: string | null }
/** How the boards of the page were left: a slope's card opens over it, and Back finds them so. */
let left: {resort: string; boards: Partial<Record<Board, Left>>} | null = null
/** The page was closed: the next time its boards are closed as well. */
export const forgetBoards = (): void => { left = null }

function useLeft(resort: string, board: Board): [Left, (to: Left) => void] {
    const [now, setNow] = useState<Left>(() => left?.resort === resort ? left.boards[board] ?? {} : {})
    return [now, to => {
        const next = {...now, ...to}
        left = {resort, boards: {...left?.resort === resort ? left.boards : {}, [board]: next}}
        setNow(next)
    }]
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text'
const LINK = `text-accent-text underline-offset-2 ${FOCUS}`
const OTHER = 'var(--sign-other)'
const GRADE: readonly StringKey[] = ['resort.blue', 'resort.red', 'resort.black']
const KIND: Record<LiftKind, StringKey> = {cabin: 'resort.cabin', chair: 'resort.chair', drag: 'resort.drag', carpet: 'resort.carpet', other: 'resort.other'}
const shut = (x: {state: State | null}) => x.state === 'c' || x.state === 'p'
const ring = (on: boolean) => on ? '0 0 0 2px var(--surface-2), 0 0 0 4.5px var(--accent)' : undefined
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

/** One tile: how much is open there, and with a tap the signs. */
function Tile({id, title, count, all, things, left, onLeft, children}: {
    id: Board; title: string; count: [number, number] | null; all: number; things: (Lift | Slope)[]; left: Left; onLeft: (to: Left) => void; children: ReactNode;
}) {
    const {t} = useLang(), list = useId(), open = !!left.open
    const closed = things.filter(x => x.state === 'c'), on = things.filter(x => x.state === 'o'), few = closed.length <= on.length ? closed : on
    const head = <>
        <span className={`flex items-center gap-2 ${count ? 'mb-1.5' : ''}`}>
            <span className="flex-1 min-w-0 text-headline font-bold">{title}</span>
            <span className="shrink-0 text-subhead text-ink-2 tabular-nums">{count ? format(t('status.ofOpen'), {n: count[0], all: count[1]}) : all}</span>
            {things.length > 0 && <span className={`shrink-0 -mr-1 text-ink-3 turns flex ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>}
        </span>
        {count && <span aria-hidden="true" className="block h-1.5 rounded-full bg-separator overflow-hidden"><span className="block h-full rounded-full bg-ok" style={{width: `${Math.min(1, count[0] / count[1]) * 100}%`}}/></span>}
        {!open && few.length > 0 && few.length <= 5 && <span className="block mt-1.5 text-footnote text-ink-2 truncate">
            {format(t(few === closed ? 'status.fewClosed' : 'status.fewOpen'), {names: few.map(x => x.no ?? x.name).join(', ')})}</span>}
    </>
    const box = `w-full block px-4 text-left text-ink ${count ? 'pt-3' : 'pt-3.5'} ${open ? 'pb-1' : 'pb-3.5'}`
    return <section className="bg-surface-2 rounded-tile overflow-hidden" data-testid={`board-${id}`}>
        {things.length ? <button type="button" aria-expanded={open} aria-controls={list} onClick={() => onLeft({open: !open})} className={`${box} active:bg-separator ${FOCUS}`}>{head}</button>
            : <div className={box}>{head}</div>}
        <Fold open={open} id={list} className="px-4 pb-3">{children}</Fold>
    </section>
}

const Strike = () => <svg viewBox="0 0 36 36" className="absolute -inset-0.5" aria-hidden="true"><path d="M7 29L29 7" stroke="var(--ink-3)" strokeWidth="2.5" opacity=".55"/></svg>
const Warning = ({className}: {className?: string}) => <svg viewBox="0 0 16 16" width="15" height="15" className={className} aria-hidden="true"><path d="M8 1.5L15 14H1z" fill="var(--steeper)" stroke="var(--steeper-edge)" strokeWidth="1.5" strokeLinejoin="round"/></svg>

/** Full of colour: recorded. Pale with a dashed edge, as on the map: nobody has recorded it; with a whole edge: our map does
 *  not have it. Grey and struck through: closed. */
function SlopeSign({s, on}: {s: Slope; on: boolean}) {
    const {t} = useLang()
    const full = s.grade === null ? OTHER : GRADE_COLORS[s.grade], off = shut(s), solid = !off && s.recorded === true
    const text = s.no ?? (s.name || '–'), long = !s.no && !!s.name, edge = off ? 'var(--ink-3)' : `color-mix(in srgb, ${full} var(--sign-own), var(--on-sign))`
    const style: CSSProperties = solid ? {color: 'var(--on-sign)', background: full, boxShadow: ring(on) ?? '0 0 0 1px var(--separator)'} : {
        color: off ? 'var(--ink-2)' : edge, background: off ? 'transparent' : `color-mix(in srgb, ${full} 14%, var(--surface))`,
        border: `2px ${s.recorded === false ? 'dashed' : 'solid'} ${edge}`, boxShadow: ring(on)}
    return <span className={`relative grid place-items-center h-9 max-w-full rounded-full font-bold tabular-nums ${long ? 'px-3 text-footnote' : text.length > 3 ? 'w-9 text-[11px]' : 'w-9 text-[14px]'}`} style={style}>
        {off && !long && <Strike/>}
        <span className={`relative truncate max-w-full ${off && long ? 'line-through' : ''}`} title={text === '–' ? t('est.unnamed') : undefined}>{text}</span>
        {isSteeper(s) && <Warning className="absolute -top-1 -right-1"/>}
    </span>
}

/** A lift's sign is square, where a slope's is round. */
function LiftSign({l, on}: {l: Lift; on: boolean}) {
    const off = shut(l), long = !l.no, text = l.no ?? l.name
    return <span className={`relative grid place-items-center h-9 max-w-full rounded-[9px] font-bold tabular-nums ${long ? 'px-2.5 text-footnote' : text.length > 3 ? 'w-9 text-[11px]' : 'w-9 text-[14px]'}`}
                 style={{color: off ? 'var(--ink-2)' : 'var(--on-lift-sign)', background: off ? 'transparent' : 'var(--lift-sign)', border: off ? '2px solid var(--ink-3)' : undefined, boxShadow: ring(on)}}>
        {off && !long && <Strike/>}
        <span className={`relative truncate max-w-full ${off && long ? 'line-through' : ''}`}>{text}</span>
    </span>
}

const Note = ({children, strong}: {children: ReactNode; strong?: boolean}) => <p className={`m-0 mt-0.5 text-footnote ${strong ? 'font-semibold text-ink' : 'text-ink-2'}`}>{children}</p>
const Swatch = ({pct}: {pct: number}) => <i aria-hidden="true" className={`inline-block w-2.5 h-2.5 mr-1 rounded-sm ${SWATCH_RING}`} style={{background: pisteColor(pct)}}/>

/** What is known of the picked one, under its row. */
function About({title, state, onMap, children}: {title: string; state: State | null; onMap?: () => void; children: ReactNode}) {
    const {t} = useLang()
    return <div className={`bg-surface rounded-btn px-3 pt-3 my-1 fades-in ${onMap ? 'pb-1' : 'pb-3'}`} data-testid="sign-about">
        <div className="flex items-start gap-2">
            <p className="m-0 flex-1 min-w-0 text-callout font-semibold break-words">{title}</p>
            {state && state !== 'u' && <span className={`shrink-0 text-footnote font-semibold px-2 py-0.5 rounded-full ${state === 'o' ? 'text-ok' : 'text-ink-2 bg-separator'}`}>{t(STATE_KEY[state])}</span>}
        </div>
        {children}
        {onMap && <Button variant="plain" small className="!px-0" onClick={onMap}>{t('resort.onMap')}</Button>}
    </div>
}

function AboutSlope({s, onRun, onSpot}: {s: Slope} & SignActions) {
    const {t} = useLang(), {run: r, spot} = s, about = r && (r.rough || r.rec <= 1) ? '≈' : ''
    const title = [s.no && (s.name ? s.no : runTitle(s.no, t)), s.name].filter(Boolean).join(' · ') || t('est.unnamed')
    return <About title={title} state={s.state} onMap={r ? () => onRun(r) : spot && onSpot ? () => onSpot(spot) : undefined}>
        {r && <p className="m-0 mt-1 text-subhead text-ink-2 tabular-nums">
            <span className="whitespace-nowrap"><Swatch pct={r.avg}/>{t('resort.avg')} {about}{r.avg}%</span>
            {r.max !== null && <> · <span className="whitespace-nowrap"><Swatch pct={r.max}/>{t('resort.max')} {about}{r.max}%</span></>}
        </p>}
        {r && r.rec > 0 && <Note>{r.rec === 1 ? t('resort.oneRec') : r.rough ? t('resort.few') : format(t('resort.based'), {n: r.rec})}</Note>}
        {r && r.rec === 0 && <Note>{t('resort.estimate')}</Note>}
        {!r && <Note>{t(s.recorded === null ? 'resort.notOursNote' : 'resort.bareNote')}</Note>}
        {r && isSteeper(s) && <Note strong>{format(t(countKey(r.steeper, 'resort.sectionsOne', 'resort.sections')), {n: r.steeper})}</Note>}
    </About>
}

function AboutLift({l, onLift}: {l: Lift} & Pick<SignActions, 'onLift'>) {
    const {t} = useLang(), kind = LIFT[l.kind], {line, spot} = l, name = [l.no, l.name].filter(Boolean).join(' · ')
    return <About title={name} state={l.state} onMap={line && spot && onLift ? () => onLift({line, name, at: spot}) : undefined}>
        {(kind || l.hours) && <p className="m-0 mt-1 text-subhead text-ink-2 tabular-nums">{[kind && t(kind), l.hours].filter(Boolean).join(' · ')}</p>}
    </About>
}

interface Tab<T> { id: string; label: string; dot?: string; its: T[] }

/** One colour or kind at a time, in seven columns; what is known of a tapped one opens under its row. */
function Signs<T extends Lift | Slope>({label, tabs, small, left, onLeft, say, sign, about}: {
    label: string; tabs: Tab<T>[]; small?: boolean; left: Left; onLeft: (to: Left) => void; say: (x: T) => string; sign: (x: T, on: boolean) => ReactNode; about: (x: T) => ReactNode;
}) {
    const group = useRef<HTMLDivElement>(null), tab = tabs.find(x => x.id === left.tab) ?? tabs[0]
    useMark(group, tab.id)
    /** A name takes as many columns as it needs. */
    const span = (x: T) => x.no || !x.name ? 1 : Math.min(7, Math.ceil((x.name.length * 7.3 * currentTextScale() + 38) / 46))
    return <>
        {tabs.length > 1 && <div ref={group} role="radiogroup" aria-label={label} onKeyDown={radioKeys} className="relative isolate grid grid-flow-col auto-cols-fr mt-3 bg-separator rounded-btn p-[2px]">
            {tabs.map(({id, label, dot, its}, i) => {
                const on = id === tab.id, known = its.filter(x => x.state !== null)
                return <button key={id} type="button" role="radio" aria-checked={on} tabIndex={radioTab(on, i === 0, true)} onClick={() => onLeft({tab: id, sel: null})}
                               className={`press-in relative min-w-0 min-h-[50px] px-1 rounded-[10px] ${on ? 'text-ink' : 'text-ink-2'} ${FOCUS}`}>
                    {on && <span data-mark="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-[10px] bg-segment-on shadow-control"/>}
                    <span className={`flex items-center justify-center gap-1.5 font-semibold ${small ? 'text-footnote leading-5' : 'text-subhead'}`}>
                        {dot && <i aria-hidden="true" className={`shrink-0 max-[359px]:hidden w-2.5 h-2.5 rounded-full ${SWATCH_RING}`} style={{background: dot}}/>}
                        <span className="min-w-0 truncate">{label}</span>
                    </span>
                    <span className="block text-footnote text-ink-2 tabular-nums">{known.length ? `${known.filter(x => x.state === 'o').length}/${known.length}` : its.length}</span>
                </button>
            })}
        </div>}
        <div className="grid grid-cols-7 mt-2 -mx-1.5" style={{gridAutoFlow: 'dense'}}>
            {tab.its.map(x => {
                const on = left.sel === x.key
                return <Fragment key={x.key}>
                    <button type="button" data-testid="sign" data-state={x.state ?? ''} aria-expanded={on} aria-label={say(x)} onClick={() => onLeft({sel: on ? null : x.key})} style={{gridColumn: `span ${span(x)}`}}
                            className={`press min-h-[44px] min-w-0 grid items-center rounded-btn ${x.no || !x.name ? 'justify-items-center' : 'justify-items-start px-[5px]'} ${FOCUS}`}>{sign(x, on)}</button>
                    {on && <div className="col-span-7 px-1.5">{about(x)}</div>}
                </Fragment>
            })}
        </div>
    </>
}

/** What the looks of the signs mean; only of those that are there. */
function Key({slopes}: {slopes: Slope[]}) {
    const {t} = useLang()
    const circle = (dash?: string, line?: boolean) => <svg width="17" height="17" viewBox="0 0 17 17" aria-hidden="true"><circle cx="8.5" cy="8.5" r="7" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={dash}/>{line && <path d="M4 13L13 4" stroke="currentColor" strokeWidth="2"/>}</svg>
    const rows: [boolean, ReactNode, StringKey][] = [
        [slopes.some(s => s.recorded === false), circle('3.2 2.3'), 'resort.bare'],
        [slopes.some(s => s.recorded === null && !shut(s)), circle(), 'resort.notOurs'],
        [slopes.some(shut), circle(undefined, true), 'resort.isClosed'],
        [slopes.some(isSteeper), <Warning/>, 'resort.isSteeper'],
    ]
    const there = rows.filter(r => r[0])
    return there.length > 0 && <p className="m-0 mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-ink-2" data-testid="sign-key">
        {there.map(([, icon, key]) => <span key={key} className="flex items-center gap-1.5">{icon}{t(key)}</span>)}</p>
}

/** When it was reported and by whom, and the resorts' own pages. */
function Source({known, now}: {known: Known[]; now: Date}) {
    const {t, lang} = useLang()
    const when = new Map<string, string[]>()
    for (const s of known) { const line = reportedLine(s.report.at, now, t, lang) ?? ''; when.set(line, [...when.get(line) ?? [], s.ties.name]) }
    const pages = [...new Map([['LiftRadar', 'https://liftradar.eu/'] as const, ...known.flatMap(s => s.report.credit).map(url => [host(url), url] as const)]).entries()]
    return <div className="px-4" data-testid="resort-source">
        <p className="m-0 text-footnote text-ink-2 break-words">
            {[...when].map(([line, names]) => <Fragment key={line}>{when.size > 1 && `${names.join(', ')}: `}{line} </Fragment>)}
            {t('status.source')} {pages.map(([name, url], i) => <Fragment key={name}>{i > 0 && ', '}<a href={url} target="_blank" rel="noopener" className={LINK}>{name}</a></Fragment>)}
        </p>
        {known.filter(s => s.ties.site).map(s => <a key={s.ties.key} href={s.ties.site} target="_blank" rel="noopener" className={`flex items-center min-h-[44px] text-subhead ${LINK}`}>
            {known.length > 1 ? format(t('status.siteOf'), {name: s.ties.name}) : t('status.site')}</a>)}
    </div>
}

/** The lifts, where somebody reports on them, and the slopes of a ski area. */
export default function ResortSigns({resort, status, onRun, onSpot, onLift}: {resort: Resort; status?: {here: Known[] | undefined; now: Date}} & SignActions) {
    const {t, lang} = useLang()
    const [lifts, setLifts] = useLeft(resort.slug, 'lifts'), [slopes, setSlopes] = useLeft(resort.slug, 'slopes')
    const now = status?.now ?? new Date(0)
    const known = (status?.here ?? []).filter(s => s.report.open !== null && ageOf(s.report.at, now) !== null)
    const itsLifts = liftsOf(known, now), itsSlopes = slopesOf(resort, known), liftCount = openOf(known, 'lifts')
    // With the day where that is not today, as the signs are far from the line with the time.
    const oldest = known.map(s => s.report.at).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
    const title = (k: StringKey) => oldest === undefined ? t(k) : listTitle(t(k), oldest, now, t, lang)
    const words = (x: Lift | Slope, more: (StringKey | false)[]) => [[x.no, x.name].filter(Boolean).join(' ') || t('est.unnamed'), ...x.state ? [t(STATE_KEY[x.state])] : [], ...more.flatMap(k => k ? [t(k)] : [])].join(', ')
    /** Closed altogether, or open without a number or a list. */
    const plain = known.filter(({report: r}) => r.open === 'closed' || !r.lifts && !r.slopes && !r.l.length && !r.r.length)
    const grades: Tab<Slope>[] = ([0, 1, 2, null] as const).map(g => ({id: String(g), label: t(g === null ? 'resort.other' : GRADE[g]), dot: g === null ? OTHER : GRADE_COLORS[g], its: itsSlopes.filter(s => s.grade === g)}))
    const kinds: Tab<Lift>[] = LIFT_KINDS.map(k => ({id: k, label: t(KIND[k]), its: itsLifts.filter(l => l.tab === k)}))
    // The reports come after the card: they unfold instead of pushing the rest down.
    return <>
        <Fold open={plain.length > 0}>{plain.map(s => <p key={s.ties.key} className="m-0 px-4 text-callout font-semibold tabular-nums" data-testid="resort-open">{known.length > 1 && `${s.ties.name}: `}{resortLine(s.report, now, t, lang)}</p>)}</Fold>
        <Fold open={liftCount !== null}>
            <Tile id="lifts" title={title('status.liftList')} count={liftCount} all={itsLifts.length} things={itsLifts} left={lifts} onLeft={setLifts}>
                {itsLifts.length > 0 && <Signs small label={t('status.liftList')} tabs={kinds.filter(x => x.its.length)} left={lifts} onLeft={setLifts} say={l => words(l, [])}
                                               sign={(l, on) => <LiftSign l={l} on={on}/>} about={l => <AboutLift l={l} onLift={onLift}/>}/>}
            </Tile>
        </Fold>
        {itsSlopes.length > 0 && <Tile id="slopes" title={title('status.slopeList')} count={openOf(known, 'slopes')} all={itsSlopes.length} things={itsSlopes} left={slopes} onLeft={setSlopes}>
            <Signs label={t('status.slopeList')} tabs={grades.filter(x => x.its.length)} left={slopes} onLeft={setSlopes} say={s => words(s, [s.recorded === false && 'resort.bare', s.recorded === null && 'resort.notOurs', isSteeper(s) && 'resort.isSteeper'])}
                   sign={(s, on) => <SlopeSign s={s} on={on}/>} about={s => <AboutSlope s={s} onRun={onRun} onSpot={onSpot}/>}/>
            <Key slopes={itsSlopes}/>
        </Tile>}
        <Fold open={known.length > 0}><Source known={known} now={now}/></Fold>
    </>
}

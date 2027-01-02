import {type ReactNode, useEffect, useId, useState} from 'react'
import {countKey, format, useLang} from '../i18n'
import {headline, hhmm, long, tightest, urgent} from '../home/words'
import type {Answer} from '../home/useLeave'
import type {Home} from '../home/store'
import {floor5, type lowestWithout, UNKNOWN_LAST} from '../route/home'
import type {Reported} from '../route/reported'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {LiftIcon} from '../ui/icons'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

export interface HomeSheetProps {
    open: boolean
    onClose: () => void
    home: Home | null
    /** `where`: the position is not known. `far`: they are far from home. */
    answer: Answer | 'where' | 'far' | 'failed' | null
    ownSpeed: boolean
    /** The way down without a lift; undefined: nobody has to know. */
    low: ReturnType<typeof lowestWithout> | undefined
    board: string | null
    onBoard: (at: string) => void
    onStart: () => void
    onDown: () => void
    onAsk: () => void
    onMark: () => void
    onHere: () => void
    onRemove: () => void
    onOpenAgain: (r: Reported) => void
    /** Whether the way with the lifts is what they look at. */
    onWay: (shown: boolean) => void
}

const Note = ({bad, children}: {bad?: boolean; children: ReactNode}) => <p className={`m-0 rounded-tile bg-surface-2 px-4 py-3 text-subhead ${bad ? 'text-danger font-semibold' : 'text-ink'}`}>{children}</p>

/** The way home: when to leave, the last ride of each lift, and what to do when it is too late. */
export default function HomeSheet({open, onClose, home, answer, ownSpeed, low, board, onBoard, onStart, onDown, onAsk, onMark, onHere, onRemove, onOpenAgain, onWay}: HomeSheetProps) {
    const {t} = useLang(), field = useId()
    const [still, setStill] = useState(false)
    useBackClose(open, onClose)
    const [was, setWas] = useState(open)
    if (was !== open) { setWas(open); setStill(false) }

    const a = typeof answer === 'object' ? answer : null, way = a?.kind === 'way' ? a : null, late = way?.state === 'late'
    const lifts = way?.way.lifts ?? [], tight = late ? tightest(lifts) : undefined
    const unsure = lifts.some(l => l.last.known !== 'list'), bad = urgent(a) === 'bad'
    const lastText = (l: typeof lifts[number]) => format(t(l.last.known === 'guess' ? 'home.lastGuess' : 'home.last'), {t: hhmm(l.last.at)})
    const showsWay = way !== null && (!late || still), stranded = late || a?.kind === 'noway'
    useEffect(() => onWay(showsWay), [onWay, showsWay])
    const title = !home ? t('home.title') : home.label ? format(t('home.titleTo'), {h: home.label}) : t('home.title')

    const closed = (says: string, shut: Reported[], more?: string) => shut.length > 0 && <div data-testid="home-closed" className="rounded-tile bg-surface-2 px-4 py-2">
        <p className="m-0 py-1 text-subhead font-semibold text-danger">{says}</p>
        {shut.map(r => <div key={r.lines[0]} className="flex items-center gap-2 min-h-[44px]">
            <span className="flex-1 min-w-0 text-body [overflow-wrap:anywhere]">{r.name ?? t(r.lift ? 'route.lift' : 'route.ski')}</span>
            <Button variant="plain" small className="shrink-0 !px-2" onClick={() => onOpenAgain(r)}>{t('route.itIsOpen')}</Button>
        </div>)}
        {more && <p className="m-0 py-1 text-subhead">{more}</p>}
    </div>
    const body = () => {
        if (!home) return <p className="m-0 text-body">{t('home.set')}</p>
        if (answer === null) return <p className="m-0 text-body text-ink-2" role="status">{t('home.loading')}</p>
        if (answer === 'where') return <p className="m-0 text-body">{t('home.where')}</p>
        if (answer === 'far') return <p className="m-0 text-body">{t('home.far')}</p>
        if (answer === 'failed') return <p className="m-0 text-body">{t('home.failed')}</p>
        if (answer.kind === 'home') return <p className="m-0 text-body">{t('home.there')}</p>
        if (answer.kind === 'off') return <p className="m-0 text-body">{t('home.off')}</p>
        return <>
            <p data-testid="home-headline" className={`m-0 text-title font-bold tabular-nums ${bad ? 'text-danger' : urgent(a) === 'soon' ? 'text-warn' : ''}`}>{headline(answer, t)}</p>
            {way && !late && <p className="m-0 -mt-2 text-subhead text-ink-2">
                {[lifts.length ? format(t(countKey(lifts.length, 'home.sumOne', 'home.sum')), {m: long(way.way.secs, t), n: lifts.length}) : long(way.way.secs, t), ownSpeed && t('home.ownSpeed')].filter(Boolean).join(', ')}</p>}
            {way?.state === 'none' && !way.doubt && <Note>{t('home.noneText')}</Note>}
            {way?.state === 'now' && <Note bad>{t('home.nowText')}</Note>}
            {tight && <Note bad>{tight.name ?? t('route.lift')}: {lastText(tight)}</Note>}
            {answer.kind === 'noway' && closed(t('home.shut'), answer.shut)}
            {showsWay && way?.doubt && closed(t('home.doubt'), way.doubt.shut, format(t('home.doubtText'), {l: way.doubt.lift ?? t('home.aLift')}))}
            {stranded && low !== undefined && <Note>{low ? format(t('home.down'), {x: low.name ? low.lift ? format(t('home.bottom'), {l: low.name}) : low.name : t('home.lowest'), m: long(low.secs, t)}) : t('home.noDown')}</Note>}
            {unsure && way && <div className="rounded-tile bg-surface-2 px-4 py-3 flex flex-col gap-2">
                <p data-testid="home-estimate" className="m-0 text-subhead">{way.guess ? format(t('home.guess'), {t: hhmm(UNKNOWN_LAST)}) : t('home.typed')}</p>
                <label htmlFor={field} className="flex items-center gap-3 text-subhead font-semibold">
                    <span className="flex-1 min-w-0">{t('home.board')}</span>
                    <input id={field} type="time" value={board ?? hhmm(UNKNOWN_LAST)} onChange={e => { if (/^\d\d:\d\d$/.test(e.target.value)) onBoard(e.target.value) }} className={`${fieldClass} !w-[152px] shrink-0 tabular-nums`}/>
                </label>
            </div>}
            {showsWay && lifts.length > 0 && <ol data-testid="home-lifts" className="list-none m-0 p-0 divide-y divide-separator">
                {lifts.map((l, i) => <li key={i} className="flex items-center gap-3 min-h-[52px] py-1.5">
                    <span className="shrink-0 text-ink-2"><LiftIcon size={20}/></span>
                    <span className="flex-1 min-w-0"><span className="block text-body [overflow-wrap:anywhere]">{l.name ?? t('route.lift')}</span>
                        <span className="block text-footnote text-ink-2 tabular-nums">{lastText(l)}</span></span>
                    <strong className="shrink-0 text-body tabular-nums">{format(t('home.by'), {t: hhmm(floor5(l.by))})}</strong>
                </li>)}
            </ol>}
            {showsWay && way && <p className="m-0 text-footnote text-ink-2">{[lifts.length > 0 && t('home.spare'), way.way.black && t('home.black'),
                way.way.walk >= 100 && format(t('home.walk'), {m: Math.round(way.way.walk / 50) * 50})].filter(Boolean).join(' ')}</p>}
        </>
    }
    const footer = !home ? <div className="flex flex-col gap-2"><Button full onClick={onMark}>{t('home.setMap')}</Button><Button variant="secondary" full onClick={onHere}>{t('home.setHere')}</Button></div>
        : answer === 'where' ? <Button full onClick={onAsk}>{t('home.ask')}</Button>
        : showsWay ? <Button full onClick={onStart}>{t('home.start')}</Button>
        : stranded && (low || late) ? <div className="flex flex-col gap-2">{low && <Button full onClick={onDown}>{t('home.downGo')}</Button>}
            {late && <Button variant="secondary" full onClick={() => setStill(true)}>{t('home.still')}</Button>}</div>
        : undefined
    return (
        <BottomSheet open={open} onClose={onClose} title={title} footer={footer}>
            <div data-testid="home-sheet" className="flex flex-col gap-3">
                {body()}
                {home && <Button variant="plain" small className="self-start -ml-4" onClick={onRemove}>{t('home.remove')}</Button>}
            </div>
        </BottomSheet>
    )
}

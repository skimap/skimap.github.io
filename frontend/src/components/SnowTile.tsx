import {type ReactNode, useEffect, useId, useRef, useState} from 'react'
import {format, type StringKey, useLang} from '../i18n'
import {COUNTS_MS, flushSnow, keepAnswer, myAnswer, snowAt, type SnowAnswer, type SnowCard, type SnowPlace, type SnowPoint} from '../snow/snow'
import {useNear, type Near} from '../snow/useNear'
import {hhmm} from '../sun/clock'
import {Button} from '../ui/Button'
import {Fold} from '../ui/Fold'
import {ChevronIcon} from '../ui/icons'
import {Flake, ThumbIcon} from '../ui/snowIcons'
import {WithOwnWeather} from './OwnWeather'

export const SNOW_WORDS = ['snow.icy', 'snow.hard', 'snow.perfect', 'snow.heavy', 'snow.slushy'] as const satisfies readonly StringKey[]
const LIKELY = ['snow.likelyIcy', 'snow.likelyHard', 'snow.likelyPerfect', 'snow.likelyHeavy', 'snow.likelySlushy'] as const satisfies readonly StringKey[]
const POINTS = [0, 1, 2, 3, 4] as const
const TILE = 'bg-surface-2 rounded-tile p-3 flex flex-col gap-2.5'
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text'

/** "just now", "20 min ago", "2 h ago". */
function ago(at: number, now: number, t: (k: StringKey) => string): string {
    const min = Math.floor((now / 1000 - at) / 60)
    return min < 3 ? t('snow.now') : min < 60 ? format(t('snow.minAgo'), {n: min}) : format(t('snow.hourAgo'), {n: Math.floor(min / 60)})
}

/** "14:20", by the phone's own clock. */
const clock = (ms: number) => { const d = new Date(ms); return hhmm(d.getHours() * 60 + d.getMinutes()) }

/** The snowflake, the word and where it is from. */
function Said({point, word, children}: {point: SnowPoint; word: StringKey; children: ReactNode}) {
    const {t} = useLang()
    return <>
        <span className="shrink-0 text-accent-text flex"><Flake k={point} size={40}/></span>
        <p className="relative m-0 min-w-0 text-headline font-bold" data-testid="snow-said">
            {t(word)}
            <span className="block text-footnote font-normal text-ink-2">{children}</span>
        </p>
    </>
}

/** The prediction alone, for a time that nobody can confirm: the sun view. The day server only ever asks our own weather
 *  server (day/snowweather.py), so every prediction has its mark. */
export function SnowEstimate({point, onOwnWeather}: {point: SnowPoint; onOwnWeather?: () => void}) {
    const {t} = useLang()
    return (
        <section className={`${TILE} fades-in`} data-testid="snow" aria-label={t('snow.title')}>
            <div className="flex items-center gap-3"><Said point={point} word={LIKELY[point]}><WithOwnWeather text={t('snow.from')} onTap={onOwnWeather}/></Said></div>
        </section>
    )
}

/** The tile itself. `mine`: what this phone said; `onSay`: a new answer. `row`: one line, as high and as wide in its
 *  columns as the tilt below it (SegmentSheet.tsx); the question opens under it, in the same tile. */
export function SnowFace({card, mine, near, asked = false, onFind, onSay, onOwnWeather, now = Date.now(), row = false}: {
    card: SnowCard; mine: SnowAnswer | null; near: Near | null
    /** They tapped to say that they are here. */
    asked?: boolean
    onFind: () => void; onSay: (point: SnowPoint) => void; now?: number
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void
    row?: boolean
}) {
    const {t} = useLang()
    const [open, setOpen] = useState(false)
    const title = useId()
    // No was tapped, and how it really is not yet.
    const [no, setNo] = useState(false)
    const {people} = card, shown = people?.point ?? card.point
    const said = mine?.point ?? null
    const right = !no && said === shown, wrong = no || (said !== null && said !== shown)
    // This phone's own answer is there before the server has it.
    const last = mine && (!card.last || mine.at / 1000 >= card.last.at) ? {point: mine.point, at: mine.at / 1000} : card.last
    // What opens under a card's edge comes into sight.
    const tile = useRef<HTMLElement>(null)
    const show = () => tile.current?.scrollIntoView?.({block: 'nearest', behavior: 'smooth'})
    const thumb = (yes: boolean) => {
        const on = yes ? right : wrong
        return (
            <button type="button" aria-pressed={on} data-thumb={yes ? 'up' : 'down'} onClick={() => { setNo(!yes); if (yes) onSay(shown) }}
                    className={`press flex-1 min-w-0 min-h-[50px] px-2 rounded-btn flex items-center justify-center gap-2 text-body font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-surface text-accent-text'} ${FOCUS}`}>
                <ThumbIcon down={!yes}/>{t(yes ? 'snow.yes' : 'snow.no')}
            </button>
        )
    }
    const source = people ? format(t('snow.said'), {n: people.n, when: ago(people.at, now, t)}) : <WithOwnWeather text={t('snow.from')} onTap={onOwnWeather}/>
    const word = people ? SNOW_WORDS[shown] : LIKELY[shown]
    const notes = <>
        {people && <p className="relative m-0 text-footnote text-ink-2">
            <WithOwnWeather text={format(t('snow.expected'), {what: t(SNOW_WORDS[card.point]).toLowerCase()})} onTap={onOwnWeather}/>
        </p>}
        {!people && last && last.point !== shown && <p className="m-0 text-footnote text-ink-2" data-testid="snow-one">
            {format(t('snow.one'), {what: t(SNOW_WORDS[last.point]).toLowerCase(), when: ago(last.at, now, t)})}
        </p>}
    </>
    const ask = <>
        {near === 'ask' && <Button variant="secondary" onClick={onFind}>{t('snow.here')}</Button>}
        {asked && (near === 'away' || near === 'no') && <p role="status" className="m-0 text-footnote text-ink-2">{t(near === 'away' ? 'snow.away' : 'snow.noPlace')}</p>}
        {near === 'here' && <>
            {/* Positioned, so that it lies over the finger-sized area of the check above. */}
            <div className="relative flex items-center gap-2">
                <p className="m-0 flex-1 min-w-0 text-subhead font-semibold">{t('snow.ask')}</p>
                <div className="flex gap-2 w-[62%]">{thumb(true)}{thumb(false)}</div>
            </div>
            <Fold open={wrong} onOpen={show}>
                <p className="m-0 mb-1.5 text-subhead font-semibold">{t('snow.really')}</p>
                <div className="relative grid grid-cols-5">
                    <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-[23px] h-0.5 bg-field-border"/>
                    {POINTS.map(k => {
                        const on = said === k && k !== shown, off = k === shown
                        return (
                            <button key={k} type="button" disabled={off} aria-pressed={on} data-point={k} onClick={() => { setNo(false); onSay(k) }}
                                    className={`press relative min-w-0 min-h-[72px] flex flex-col items-center gap-1 rounded-btn ${FOCUS}`}>
                                <span className={`w-[46px] h-[46px] rounded-full grid place-items-center ${on ? 'bg-accent text-on-accent' : off ? 'bg-surface-2 text-ink-3 border border-separator' : 'bg-surface text-accent-text'}`}><Flake k={k}/></span>
                                <span className={`text-footnote ${on ? 'font-semibold text-ink' : off ? 'text-ink-3 line-through' : 'text-ink-2'}`}>{t(SNOW_WORDS[k])}</span>
                            </button>
                        )
                    })}
                </div>
                <p className="m-0 mt-0.5 flex justify-between text-caption text-ink-2" aria-hidden="true"><span>← {t('snow.tooHard')}</span><span>{t('snow.tooSoft')} →</span></p>
            </Fold>
            <Fold open={mine !== null && !no} onOpen={show}><p role="status" className="m-0 text-footnote text-ok font-semibold">{mine?.sent === false ? t('snow.later') : format(t('snow.thanks'), {time: clock((mine?.at ?? now) + COUNTS_MS)})}</p></Fold>
        </>}
    </>
    if (row) {
        // Away from the slope there is nothing to say, so nothing to open.
        const opens = near === 'here' || near === 'ask' || (asked && near !== null)
        return (
            <section ref={tile} className="bg-surface-2 rounded-tile overflow-hidden fades-in" data-testid="snow" aria-label={t('snow.title')}>
                <div className="relative min-h-[64px] px-3 py-2 flex items-center gap-3" aria-live="polite">
                    {opens && <button type="button" data-testid="snow-open" aria-expanded={open} aria-labelledby={title} onClick={() => setOpen(!open)}
                                     className="absolute inset-0 rounded-tile active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text"/>}
                    <span className="relative pointer-events-none shrink-0 w-[70px] grid place-items-center text-accent-text"><Flake k={shown} size={40}/></span>
                    <div className="relative pointer-events-none flex-1 min-w-0 flex flex-col gap-0.5 [&_button]:pointer-events-auto">
                        <p className="relative m-0 text-callout font-semibold" data-testid="snow-said">
                            <span id={title}>{t(word)}</span>
                            <span className="block text-footnote font-normal text-ink-2">{source}</span>
                        </p>
                        {notes}
                    </div>
                    {opens && <span className={`relative pointer-events-none shrink-0 text-ink-3 turns flex ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>}
                </div>
                <Fold open={open && opens} onOpen={show} className="px-3 pb-3 flex flex-col gap-2.5">{ask}</Fold>
            </section>
        )
    }
    return (
        <section ref={tile} className={`${TILE} fades-in`} data-testid="snow" aria-label={t('snow.title')}>
            <div className="flex items-center gap-3" aria-live="polite"><Said point={shown} word={word}>{source}</Said></div>
            {notes}
            {ask}
        </section>
    )
}

/** The tile without words, as tall as its first lines: what is under it stays where it is when the words come. */
export function SnowBones({row = false}: {row?: boolean}) {
    return (
        <div aria-hidden="true" data-testid="snow-wait" className={row ? 'bg-surface-2 rounded-tile min-h-[64px] px-3 py-2 flex items-center' : TILE}>
            <div className="flex-1 flex items-center gap-3">
                <span className={`bone block w-10 h-10 rounded-full ${row ? 'mx-[15px]' : ''}`}/>
                <div className="flex-1">
                    <span className={`bone block scale-y-[.7] rounded-full w-1/2 ${row ? 'text-callout' : 'text-headline'}`}>&nbsp;</span>
                    <span className="bone block scale-y-[.7] rounded-full w-2/3 text-footnote">&nbsp;</span>
                </div>
            </div>
        </div>
    )
}

function Known({place, card, onCard, onOwnWeather, row}: {place: SnowPlace; card: SnowCard; onCard: (c: SnowCard) => void; onOwnWeather?: () => void; row?: boolean}) {
    const {near, asked, find} = useNear(place.at)
    const [mine, setMine] = useState(() => myAnswer(place.run))
    const {run} = place
    useEffect(() => setMine(myAnswer(run)), [run, card])
    const say = async (point: SnowPoint) => {
        // Until the server has it, it counts as sent: "sent later" shows only when that did not work.
        setMine({...keepAnswer(place, card.people?.point ?? card.point, card.people ? 'people' : 'model', point), sent: true})
        const now = (await flushSnow()).get(run)
        if (now) onCard(now); else setMine(myAnswer(run))
    }
    return <SnowFace card={card} mine={mine} near={near} asked={asked} onFind={find} onSay={p => void say(p)} onOwnWeather={onOwnWeather} row={row}/>
}

/** What the snow is like on a slope. Holds its place while the answer is on its way, and folds away when there is none. */
export default function SnowTile({place, onOwnWeather, row}: {place: SnowPlace; onOwnWeather?: () => void; row?: boolean}) {
    const [card, setCard] = useState<SnowCard | null | undefined>(undefined)
    const {at: [lat, lon], run, aspect, slope} = place
    useEffect(() => {
        let live = true
        void flushSnow()
        void snowAt({at: [lat, lon], run, aspect, slope}).then(c => { if (live) setCard(c) })
        return () => { live = false }
    }, [lat, lon, run, aspect, slope])
    return <Fold open={card !== null}>{card ? <Known place={place} card={card} onCard={setCard} onOwnWeather={onOwnWeather} row={row}/> : <SnowBones row={row}/>}</Fold>
}

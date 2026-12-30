// The owner's page on the snow model (day/snow.py): how often it is right and what it learned.
import type {ReactNode} from 'react'
import {countKey, format, type Lang, type StringKey, useLang} from '../i18n'
import type {SnowModelInfo} from '../day/client'
import {formatDate} from '../map/descents'
import {ListGroup, ListRow} from '../ui/List'
import {SNOW_WORDS} from './SnowTile'

/** The model's inputs (NAMES in day/snowmodel.py). One that a newer server adds is left out. */
const FACTS: Record<string, StringKey> = {
    frost: 'snowModel.frost', warm: 'snowModel.warm', thaw: 'snowModel.thaw', refrozen: 'snowModel.refrozen', night: 'snowModel.night', clear: 'snowModel.clear',
    sun: 'snowModel.sun', sunwarm: 'snowModel.sunwarm', fresh: 'snowModel.fresh', older: 'snowModel.older', rain: 'snowModel.rain', wind: 'snowModel.wind',
    fog: 'snowModel.fog', high: 'snowModel.high', steep: 'snowModel.steep', hour: 'snowModel.hour',
}
const percent = (yes: number, of: number) => Math.round(yes / of * 100)

/** How much a resort's own correction does: a step of the scale is about 3 on the model's own measure. */
function shiftWord(shift: number): StringKey {
    const much = Math.abs(shift)
    if (much < 0.25) return 'snowModel.hardly'
    return much < 1 ? (shift < 0 ? 'snowModel.bitHarder' : 'snowModel.bitSofter') : shift < 0 ? 'snowModel.harder' : 'snowModel.softer'
}

const Note = ({children}: {children: ReactNode}) => <p className="m-0 mt-1.5 px-4 text-footnote text-ink-2">{children}</p>

function Bar({name, yes, of, main = false}: {name: string; yes: number; of: number; main?: boolean}) {
    const n = percent(yes, of)
    return (
        <div className="px-4 py-2.5">
            <p className="m-0 flex justify-between gap-3 text-body">
                <span className={main ? 'font-semibold' : ''}>{name}</span>
                <span className={`tabular-nums ${main ? 'font-semibold' : 'text-ink-2'}`}>{n}%{!main && ` · ${yes}/${of}`}</span>
            </p>
            <div className="mt-1.5 h-1.5 rounded-full bg-separator overflow-hidden" aria-hidden="true">
                <div className={`h-full rounded-full ${main ? 'bg-accent' : 'bg-ink-3'}`} style={{width: `${n}%`}}/>
            </div>
        </div>
    )
}

const weekName = (monday: string, lang: Lang) =>
    new Intl.DateTimeFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {month: 'short', day: 'numeric', timeZone: 'UTC'}).format(new Date(`${monday}T00:00:00Z`))

export default function SnowModel({info}: {info: SnowModelInfo}) {
    const {t, lang} = useLang()
    const {right, missed, version} = info
    const word = (k: number) => t(SNOW_WORDS[k]).toLowerCase()
    const facts = [...info.learned].sort((a, b) => Number(b[1] !== 0) - Number(a[1] !== 0)).filter(([name]) => name in FACTS)
    return (
        <div className="flex flex-col gap-5" data-testid="snow-model">
            {right.of === 0 ? <p className="m-0 px-4 text-body">{t('snowModel.none')}</p> : <div>
                <ListGroup label={t('snowModel.right')} aside={format(t(countKey(right.of, 'snowModel.ofOne', 'snowModel.of')), {n: right.of})}>
                    <Bar main name={t('snowModel.overall')} {...right}/>
                    {info.weeks.map(w => <Bar key={w.week} name={format(t('snowModel.week'), {day: weekName(w.week, lang)})} yes={w.yes} of={w.of}/>)}
                </ListGroup>
                <Note>{t('snowModel.rightNote')}</Note>
            </div>}
            {missed.most && <ListGroup label={t('snowModel.wrong')}>
                <ListRow title={t('snowModel.oneStep')} value={String(missed.one)}/>
                <ListRow title={t('snowModel.moreSteps')} value={String(missed.more)}/>
                <ListRow title={format(t('snowModel.mostOften'), {said: word(missed.most[0]), was: word(missed.most[1])})}/>
            </ListGroup>}
            {info.resorts.length > 0 && <div>
                <ListGroup label={t('snowModel.local')}>{info.resorts.map(r => (
                    <div key={r.name} className="min-h-[44px] flex items-center gap-3 px-4 py-2">
                        <span className="flex-1 min-w-0 text-body font-semibold break-words">{r.name}
                            <span className="block text-footnote font-normal text-ink-2">{format(t(countKey(r.days, 'snowModel.dayOne', 'snowModel.days')), {n: r.days})}</span>
                        </span>
                        <span className="shrink-0 text-body text-ink-2">{t(shiftWord(r.shift))}</span>
                    </div>
                ))}</ListGroup>
                <Note>{t('snowModel.localNote')}</Note>
            </div>}
            <div>
                <ListGroup label={t('snowModel.learned')}>{facts.map(([name, sign]) =>
                    <ListRow key={name} title={t(FACTS[name])} value={t(sign < 0 ? 'snowModel.harder' : sign > 0 ? 'snowModel.softer' : 'snowModel.unsure')}/>)}</ListGroup>
                {version.id === 0 && <Note>{t('snowModel.startNote')}</Note>}
            </div>
            <div>
                <ListGroup label={t('snowModel.data')}>
                    <ListRow title={t('snowModel.answers')} value={String(info.answers)}/>
                    <ListRow title={t('snowModel.skiDays')} value={String(info.days)}/>
                    <ListRow title={t('snowModel.version')} value={formatDate(version.made, lang) ?? t('snowModel.start')}/>
                    {info.next && <ListRow title={t('snowModel.next')} value={format(t('snowModel.nextOf'), {n: info.next.seen, of: info.next.of})}/>}
                </ListGroup>
                <Note>{t('snowModel.dataNote')}</Note>
            </div>
        </div>
    )
}

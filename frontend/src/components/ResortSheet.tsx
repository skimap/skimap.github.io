import {useState} from 'react'
import {countKey, format, type StringKey, useLang} from '../i18n'
import {pisteColor} from '../legend'
import {winterName} from '../map/freshness'
import {runTitle} from '../map/runTitle'
import {GRADE_COLORS} from '../map/segments'
import {filterRuns, type Grade, gradesOf, knownRuns, type MissingRun, type Resort, type ResortRun, summary} from '../resort/resorts'
import {placeName} from '../resort/places'
import type {MissingPicture} from '../resort/useMissingPicture'
import type {Status} from '../status/useStatus'
import {Button} from '../ui/Button'
import {ChevronIcon} from '../ui/icons'
import {Segmented} from '../ui/Segmented'
import {SWATCH_RING} from '../ui/StatTile'
import BottomSheet from './BottomSheet'
import ResortWeather, {type WeatherUrls} from './ResortWeather'
import ResortStatus from './ResortStatus'
import SuggestName from './SuggestName'
import {useBackClose} from './useBackClose'

const COLOUR = ['resort.blue', 'resort.red', 'resort.black'] as const satisfies readonly StringKey[]

const Swatch = ({pct}: {pct: number}) =>
    <i aria-hidden="true" className={`inline-block w-2.5 h-2.5 mr-1 rounded-sm align-baseline ${SWATCH_RING}`} style={{background: pisteColor(pct)}}/>

/** One marked run: its colour on the signs, and the steepness that was measured. */
function RunRow({run, onClick}: {run: ResortRun; onClick: () => void}) {
    const {t} = useLang()
    const about = run.rough || run.rec <= 1 ? '≈' : ''
    const note = run.rec === 1 ? 'resort.oneRec' : run.rough ? 'resort.few' : null
    return (
        <button type="button" onClick={onClick} data-testid="resort-run"
                className="w-full min-h-[44px] flex items-center gap-3 px-4 py-2 text-left text-ink active:bg-separator focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            <span className={`shrink-0 w-5 h-5 rounded-full ${run.signed === null ? 'border-2 border-dashed border-field-border' : 'shadow-[0_0_0_1px_var(--separator)]'}`}
                  style={run.signed === null ? undefined : {background: GRADE_COLORS[run.signed]}}>
                <span className="sr-only">{run.signed === null ? t('seg.ungraded') : format(t('resort.marked'), {colour: t(COLOUR[run.signed])})}</span>
            </span>
            <span className="flex-1 min-w-0">
                <span className="block break-words text-body font-semibold">{run.name ? runTitle(run.name, t) : t('est.unnamed')}</span>
                <span className="block text-subhead text-ink-2 tabular-nums">
                    <span className="whitespace-nowrap"><Swatch pct={run.avg}/>{t('resort.avg')} {about}{run.avg}%</span>
                    {run.max !== null && <>
                        {' · '}
                        <span className="whitespace-nowrap"><Swatch pct={run.max}/>{t('resort.max')} {about}{run.max}%</span>
                    </>}
                </span>
                {run.signed !== null && run.steeper > 0 &&
                    <span className="block text-footnote font-semibold text-ink">{format(t(countKey(run.steeper, 'resort.sectionsOne', 'resort.sections')), {n: run.steeper})}</span>}
                {note && <span className="block text-footnote text-ink-2">{t(note)}</span>}
            </span>
            <span className="shrink-0 text-ink-3 flex items-center"><ChevronIcon size={18}/></span>
        </button>
    )
}

const FEW = 8

/** The marked runs that nobody has recorded, and the picture that asks for them. */
function Missing({name, runs, picture}: {name: string; runs: MissingRun[]; picture?: MissingPicture}) {
    const {t} = useLang()
    const [all, setAll] = useState(false)
    const n = runs.length
    if (n === 0) return <p className="m-0 text-subhead">{t('resort.missingNone')}</p>
    const title = format(t(countKey(n, 'resort.missingOne', 'resort.missing')), {n})
    return (
        <section className="bg-surface-2 rounded-tile p-4" data-testid="resort-missing">
            <h3 className="m-0 text-callout font-semibold">{title}</h3>
            <p className="m-0 mt-0.5 text-subhead text-ink-2">{t(countKey(n, 'resort.missingHintOne', 'resort.missingHint'))}</p>
            <ul className="list-none m-0 mt-2 p-0 flex flex-col gap-1">
                {(all || n <= FEW ? runs : runs.slice(0, FEW)).map(r => (
                    <li key={r.name} className="flex items-baseline gap-2 text-subhead">
                        <span className="shrink-0 w-3 h-3 rounded-full border-2 border-field-border relative top-0.5" style={r.signed === null ? undefined : {borderColor: GRADE_COLORS[r.signed]}}>
                            <span className="sr-only">{r.signed === null ? t('seg.ungraded') : format(t('resort.marked'), {colour: t(COLOUR[r.signed])})}</span>
                        </span>
                        <span className="min-w-0 break-words">{runTitle(r.name, t)}</span>
                    </li>
                ))}
            </ul>
            {!all && n > FEW && <Button variant="plain" small className="mt-1 !px-0" onClick={() => setAll(true)}>{format(t('resort.missingAll'), {n})}</Button>}
            {picture && (picture.url
                ? <>
                    <img src={picture.url} alt={format(t('resort.pictureOf'), {name, title})} className="block w-full mt-3 rounded-btn border border-separator"/>
                    <Button variant="secondary" full className="mt-3 !bg-surface" onClick={picture.onShare}>{t('areas.share')}</Button>
                </>
                : <Button variant="secondary" full className="mt-3 !bg-surface" disabled={picture.busy} onClick={picture.onMake}>{t(picture.busy ? 'areas.making' : 'resort.makePicture')}</Button>)}
        </section>
    )
}

/** The colour last picked and where: opening a run and coming back finds the list as it was left. */
let picked: {resort: string; grade: Grade | 'all'} | null = null

/** For the names people suggest; absent while the day server is off. */
interface Suggest { token: string | null; onNeedSignIn: () => void }

/** What is known of one ski area: how much of it was recorded, and every measured run beside its marked colour. */
export function ResortBody({resort, onRun, onEmbed, picture, suggest, weather, onOwnWeather, status}: {resort: Resort; onRun: (run: ResortRun) => void; onEmbed?: () => void; picture?: MissingPicture; suggest?: Suggest; weather?: WeatherUrls; onOwnWeather?: () => void; status?: Pick<Status, 'here' | 'now'>}) {
    const {t} = useLang()
    const grades = gradesOf(resort.runs)
    const [grade, setGrade] = useState<Grade | 'all'>(() => picked?.resort === resort.name && (picked.grade === 'all' || grades.includes(picked.grade)) ? picked.grade : 'all')
    const pick = (g: Grade | 'all') => { picked = {resort: resort.name, grade: g}; setGrade(g) }
    const {within, steeper, few} = summary(resort.runs)
    const n = resort.recordings
    return <>
        {weather && <ResortWeather resort={resort} urls={weather} onOwnWeather={onOwnWeather}/>}
        {status && <ResortStatus known={status.here} now={status.now}/>}
        {resort.estimated ? <div data-testid="resort-estimated">
            <p className="m-0 text-callout font-semibold">{format(t(countKey(resort.runs.length, 'place.countOne', 'place.count')), {n: resort.runs.length})}</p>
            <p className="m-0 mt-0.5 text-subhead text-ink-2">{t('place.note')}</p>
        </div> : <div>
            {!resort.pass && <p className="m-0 text-callout font-semibold">{format(t('resort.count'), {n: knownRuns(resort), marked: resort.marked})}</p>}
            <p className="m-0 mt-0.5 text-subhead text-ink-2">
                {format(t(countKey(n, 'resort.recordingsOne', 'resort.recordings')), {n})}
                {resort.last ? ` · ${format(t('resort.last'), {winter: winterName(resort.last)})}` : ''}
            </p>
        </div>}
        {suggest && resort.unnamed && <SuggestName {...suggest} place={{area: resort.id, lat: resort.unnamed[0], lon: resort.unnamed[1],
            near: [resort.name || resort.near || t('offline.unnamed'), resort.country].filter(Boolean).join(', ')}}/>}
        {!resort.estimated && within + steeper + few > 0 && <div className="text-subhead" data-testid="resort-summary">
            {within > 0 && <p className="m-0">{format(t(countKey(within, 'resort.withinOne', 'resort.within')), {n: within})}</p>}
            {steeper > 0 && <p className="m-0">{format(t(countKey(steeper, 'resort.steeperOne', 'resort.steeper')), {n: steeper})}</p>}
            {few > 0 && <p className="m-0 text-ink-2">{format(t(countKey(few, 'resort.tooFewOne', 'resort.tooFew')), {n: few})}</p>}
        </div>}
        {resort.missing && <Missing name={resort.name} runs={resort.missing} picture={picture}/>}
        {onEmbed && <Button variant="plain" small className="self-start !px-0" onClick={onEmbed}>{t('resort.embed')}</Button>}
        {grades.length > 1 && <Segmented label={t('resort.colour')} value={String(grade)} onChange={v => pick(v === 'all' ? 'all' : Number(v) as Grade)}
                                        options={[{value: 'all', label: t('resort.all')}, ...grades.map(g => ({value: String(g), label: t(COLOUR[g])}))]}/>}
        <div className="bg-surface-2 rounded-tile overflow-hidden divide-y divide-separator">
            {filterRuns(resort.runs, grade).map(r => <RunRow key={r.name || r.at} run={r} onClick={() => onRun(r)}/>)}
        </div>
    </>
}

/** The page of a ski area. A run opens the card of its steepest section over it, and Back returns here. */
export default function ResortSheet({resort, onClose, onRun, onShare, onEmbed, onAddDay, picture, suggest, weather, onOwnWeather, status}: {
    resort: Resort | null; onClose: () => void; onRun: (run: ResortRun) => void; onShare: () => void;
    /** Opens the code that shows this area's map on another site. */
    onEmbed: () => void;
    /** Absent while the day server is off. */
    onAddDay?: () => void;
    picture?: MissingPicture;
    suggest?: Suggest;
    /** Absent where the map's files do not say where the areas are. */
    weather?: WeatherUrls;
    /** The check of our own weather server was tapped. */
    onOwnWeather?: () => void;
    /** What is open there (status/useStatus.ts). */
    status?: Pick<Status, 'here' | 'now'>;
}) {
    const {t} = useLang()
    useBackClose(resort !== null, onClose)
    return (
        <BottomSheet open={resort !== null} onClose={onClose} title={resort ? placeName(resort, t) : ''} size="resizable" memory={resort ? `resort:${resort.slug}` : undefined}
                     footer={<div className="flex gap-2 [&>button]:px-2">
                         <Button variant="secondary" onClick={onShare}>{t('resort.share')}</Button>
                         {onAddDay && <Button className="flex-1" onClick={onAddDay}>{t('resort.addDay')}</Button>}
                     </div>}>
            <div className="flex flex-col gap-3 pb-3" data-testid="resort-sheet">
                {resort && <ResortBody key={resort.slug} resort={resort} onRun={onRun} onEmbed={onEmbed} picture={picture} suggest={suggest} weather={weather} onOwnWeather={onOwnWeather} status={status}/>}
            </div>
        </BottomSheet>
    )
}

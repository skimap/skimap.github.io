import {useEffect, useState} from 'react'
import {format, type Lang, type StringKey, useLang} from '../i18n'
import {ASSET_CACHE} from '../offline/areas'
import type {Resort} from '../resort/resorts'
import {type Sky, type SkiDay, skiDays, weatherPlace} from '../resort/weather'
import {loadForecast} from '../sun/forecast'
import {forecastAge, minus} from '../sun/hints'
import {forecastDeps, openCache} from '../sun/sources'
import {Fold} from '../ui/Fold'
import {SkyIcon} from '../ui/icons'
import {WithOwnWeather} from './OwnWeather'

/** The files that say where an area's weather is asked. */
export interface WeatherUrls { sun?: string; areas?: string }
/** `own`: our own weather server made the forecast. */
export interface CardWeather { days: SkiDay[]; elev: number; ageMs: number; own?: boolean }

const SKY = {sun: 'resort.sky.sun', part: 'resort.sky.part', cloud: 'resort.sky.cloud', rain: 'resort.sky.rain', snow: 'resort.sky.snow'} as const satisfies Record<Sky, StringKey>
const HOUR = 3600_000

const locale = (lang: Lang) => lang === 'hu' ? 'hu-HU' : 'en-GB'
const weekday = (ymd: string, lang: Lang, width: 'short' | 'long') =>
    new Intl.DateTimeFormat(locale(lang), {weekday: width, timeZone: 'UTC'}).format(new Date(`${ymd}T00:00:00Z`))

/** The forecast of an area's next ski days: undefined while it is on its way, null when there is none. */
function useCardWeather(resort: Resort, {sun, areas}: WeatherUrls): CardWeather | null | undefined {
    const [weather, setWeather] = useState<CardWeather | null | undefined>(resort.pass ? null : undefined)
    useEffect(() => {
        let live = true
        void (async () => {
            const place = await weatherPlace(resort, {sun, areas}, {fetch: (...a) => fetch(...a), cache: await openCache(ASSET_CACHE)})
            if (!live) return
            const got = place && await loadForecast(place, forecastDeps())
            const days = place && got?.forecast ? skiDays(got.forecast, new Date(), place.tz) : []
            if (live) setWeather(place && got && days.length ? {days, elev: place.elev, ageMs: got.ageMs, own: got.forecast?.own} : null)
        })().catch(() => { if (live) setWeather(null) })
        return () => { live = false }
    }, [resort, sun, areas])
    return weather
}

/** The check of our own weather server was tapped. */
interface OnOwnWeather { onOwnWeather?: () => void }

const TILE = 'bg-surface-2 rounded-tile px-1.5 pt-3 pb-2.5'
/** One column a day; each day's parts lie in these rows, with a line of words over the two rows of numbers. */
const GRID = 'relative list-none m-0 mt-1.5 p-0 grid grid-cols-5 justify-items-center'
const WORDS = 'col-span-full justify-self-stretch px-2.5 mt-1.5 pt-1.5 border-t border-separator text-footnote text-ink-2'

/** The next ski days beside each other: the sky, the temperature at noon and the fresh snow, each under its name. The height
 *  stands in the title, as it holds for all of them. */
export function WeatherTile({days, elev, ageMs, own, onOwnWeather}: CardWeather & OnOwnWeather) {
    const {t, lang} = useLang()
    const age = ageMs > HOUR ? forecastAge(ageMs) : null
    const title = format(t('resort.weatherAt'), {m: elev.toLocaleString(locale(lang))})
    return (
        <section className={`${TILE} fades-in`} data-testid="resort-weather" aria-label={title}>
            <h3 className="relative m-0 px-2.5 text-callout font-semibold">{own ? <WithOwnWeather text={title} onTap={onOwnWeather}/> : title}</h3>
            {age && <p className="m-0 px-2.5 text-footnote text-ink-2">{format(t(age.key), age.params ?? {})}</p>}
            <ul className={GRID}>
                <li aria-hidden="true" className={WORDS} style={{gridRow: 3}}>{t('resort.noon')}</li>
                <li aria-hidden="true" className={WORDS} style={{gridRow: 5}}>{t('resort.newSnow')}</li>
                {days.map((d, i) => {
                    const cm = Math.round(d.snow), at = (gridRow: number) => ({gridRow, gridColumn: i + 1})
                    return (
                        <li key={d.ymd} className="contents" data-testid="weather-day">
                            <span className="text-subhead text-ink-2" style={at(1)}>
                                <span aria-hidden="true">{d.today ? t('sun.day.today') : weekday(d.ymd, lang, 'short')}</span>
                                <span className="sr-only">{d.today ? t('sun.day.today') : weekday(d.ymd, lang, 'long')}: {t(SKY[d.sky])}, {t('resort.noon')} </span>
                            </span>
                            <span style={at(2)}><SkyIcon sky={d.sky} size={28}/></span>
                            <span className="text-body font-semibold tabular-nums" style={at(4)}>{minus(Math.round(d.temp) || 0)}°<span className="sr-only">, {t('resort.newSnow')} </span></span>
                            <span className={`text-subhead tabular-nums whitespace-nowrap ${cm > 0 ? 'font-semibold text-accent-text' : 'text-ink-2'}`} style={at(6)}>{cm}<span className="text-caption"> cm</span></span>
                        </li>
                    )
                })}
            </ul>
        </section>
    )
}

const BONE = 'bone block scale-y-[.7] rounded-full';
/** The tile without words, line by line as tall as it. */
function Bones() {
    const row = (looks: string) => [0, 1, 2, 3, 4].map(i => <span key={i} className={looks}>&nbsp;</span>)
    const words = <span className={WORDS}><span className={`${BONE} w-2/5`}>&nbsp;</span></span>
    return (
        <div aria-hidden="true" data-testid="resort-weather-wait" className={TILE}>
            <span className={`${BONE} mx-2.5 w-3/5 text-callout`}>&nbsp;</span>
            <div className={GRID}>
                {row(`${BONE} w-7 text-subhead`)}
                {row('bone block w-7 h-7 rounded-full')}
                {words}{row(`${BONE} w-9 text-body`)}
                {words}{row(`${BONE} w-9 text-subhead`)}
            </div>
        </div>
    )
}

/** Holds the tile's place while the forecast is on its way, so that nothing moves under a finger; without one it folds away. */
export default function ResortWeather({resort, urls, onOwnWeather}: {resort: Resort; urls: WeatherUrls} & OnOwnWeather) {
    const weather = useCardWeather(resort, urls)
    return <Fold open={weather !== null}>{weather ? <WeatherTile {...weather} onOwnWeather={onOwnWeather}/> : <Bones/>}</Fold>
}

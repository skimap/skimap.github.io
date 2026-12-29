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

/** The next ski days beside each other: the sky, the temperature at noon and the fresh snow. */
export function WeatherTile({days, elev, ageMs, own, onOwnWeather}: CardWeather & OnOwnWeather) {
    const {t, lang} = useLang()
    const age = ageMs > HOUR ? forecastAge(ageMs) : null
    const note = format(t('resort.weatherNote'), {m: elev.toLocaleString(locale(lang))}) + (age ? ` · ${format(t(age.key), age.params ?? {})}` : '')
    return (
        <section className={`${TILE} fades-in`} data-testid="resort-weather" aria-label={t('resort.weather')}>
            <ul className="list-none m-0 p-0 grid grid-flow-col auto-cols-fr">
                {days.map(d => {
                    const cm = Math.round(d.snow)
                    return (
                        <li key={d.ymd} className="min-w-0 flex flex-col items-center gap-0.5">
                            <span className="text-subhead text-ink-2">
                                <span aria-hidden="true">{d.today ? t('sun.day.today') : weekday(d.ymd, lang, 'short')}</span>
                                <span className="sr-only">{d.today ? t('sun.day.today') : weekday(d.ymd, lang, 'long')}: {t(SKY[d.sky])}</span>
                            </span>
                            <SkyIcon sky={d.sky} size={28}/>
                            <span className="text-body font-semibold tabular-nums">{minus(Math.round(d.temp) || 0)}°</span>
                            <span className={`text-subhead tabular-nums whitespace-nowrap ${cm > 0 ? 'font-semibold text-accent-text' : 'text-ink-2'}`}>{cm} cm</span>
                        </li>
                    )
                })}
            </ul>
            <p className="relative m-0 mt-1.5 text-footnote text-ink-2 text-center">
                {own ? <WithOwnWeather text={note} onTap={onOwnWeather}/> : note}
            </p>
        </section>
    )
}

const BONE = 'bone block scale-y-[.7] rounded-full';
/** The tile without words, line by line as tall as it. */
function Bones() {
    return (
        <div aria-hidden="true" data-testid="resort-weather-wait" className={TILE}>
            <div className="grid grid-flow-col auto-cols-fr">
                {[0, 1, 2, 3, 4].map(i => (
                    <div key={i} className="flex flex-col items-center gap-0.5">
                        <span className={`${BONE} w-7 text-subhead`}>&nbsp;</span>
                        <span className="bone block w-7 h-7 rounded-full"/>
                        <span className={`${BONE} w-9 text-body`}>&nbsp;</span>
                        <span className={`${BONE} w-9 text-subhead`}>&nbsp;</span>
                    </div>
                ))}
            </div>
            <span className={`${BONE} mt-1.5 mx-auto w-3/5 text-footnote`}>&nbsp;</span>
        </div>
    )
}

/** Holds the tile's place while the forecast is on its way, so that nothing moves under a finger; without one it folds away. */
export default function ResortWeather({resort, urls, onOwnWeather}: {resort: Resort; urls: WeatherUrls} & OnOwnWeather) {
    const weather = useCardWeather(resort, urls)
    return <Fold open={weather !== null}>{weather ? <WeatherTile {...weather} onOwnWeather={onOwnWeather}/> : <Bones/>}</Fold>
}

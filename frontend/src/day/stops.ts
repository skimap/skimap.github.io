// The stops of the person's own day as the day server tells them (day/stops.py): the words and minutes on the day's card,
// and correcting one. They never go into the day's picture.
import {useCallback, useEffect, useState} from 'react'
import {format, STRINGS, type Lang, type StringKey} from '../i18n'
import {loadEuAreas} from '../map/euAreas'
import {HOME_CLOCK, zoneAt} from '../resort/weather'
import {hhmm, localParts} from '../sun/clock'
import {correctStop, dayStops, type DayStop, type StopKind} from './client'

/** For what must not break into two lines. */
const whole = (s: string) => s.replace(/ /g, '\u00a0')

/** Whole minutes, at least one; from an hour on with hours. */
export function stopTime(seconds: number, lang: Lang): string {
  const t = STRINGS[lang], all = Math.max(1, Math.round(seconds / 60)), h = Math.floor(all / 60), min = all % 60
  return whole([h > 0 && format(t['day.stops.h'], {n: h}), (min > 0 || h === 0) && format(t['day.stops.min'], {n: min})].filter(Boolean).join(' '))
}

const sum = (stops: DayStop[]) => stops.reduce((all, s) => all + s.s, 0)
const split = (stops: DayStop[]) => {
  const of = (kind: DayStop['kind']) => stops.filter(s => s.kind === kind)
  return {lift: of('lift'), huts: stops.filter(s => s.kind === 'hut' || s.kind === 'toilet'), wait: of('wait'), other: of('other')}
}

/** The one line that always shows: only what the day had. */
export function stopsLine(stops: DayStop[], lang: Lang): string {
  const t = STRINGS[lang], {lift, huts, wait, other} = split(stops)
  const parts = ([['day.stops.lineLift', lift], ['day.stops.lineHut', huts], ['day.stops.lineWait', wait]] as const)
    .filter(([, of]) => of.length > 0).map(([key, of]) => whole(format(t[key], {time: stopTime(sum(of), lang)})))
  const line = parts.join(' · ')
  return line ? line[0].toUpperCase() + line.slice(1) : format(t['day.stops.lineOther'], {time: stopTime(sum(other), lang)})
}

export const KIND_LABEL: Record<StopKind, StringKey> = {
  lift: 'day.stops.lift', hut: 'day.stops.hut', toilet: 'day.stops.toilet', wait: 'day.stops.wait', other: 'day.stops.other',
}
/** What the stop is called; a hut by its name, where that is known. */
export const stopLabel = (stop: Pick<DayStop, 'kind' | 'name'>, lang: Lang): string =>
  stop.kind === 'hut' && stop.name ? stop.name : STRINGS[lang][KIND_LABEL[stop.kind]]

/** When it began, by the clock of the ski area. */
export const stopClock = (at: number, tz: string): string => hhmm(localParts(new Date(at * 1000), tz).minutes)

/** The stops with the one that starts at `at` corrected; null: as estimated. */
export const withKind = (stops: DayStop[], at: number, kind: StopKind | null): DayStop[] => stops.map(s => {
  if (s.at !== at) return s
  const {was = s.kind, ...rest} = s
  return kind === null || kind === was ? {...rest, kind: was} : {...rest, kind, was}
})

export interface DayStops {
  /** undefined: on their way. null: none to show (no stops, an older day server, the recording is gone, offline). */
  stops: DayStop[] | null | undefined
  /** The clock of the ski area. */
  tz: string
  /** Shown at once; false when the server did not take it, and then all is as before. */
  correct: (at: number, kind: StopKind | null) => Promise<boolean>
}

/** `areasUrl`: the list of ski areas, for the clock. */
export function useDayStops(id: string | null, token: string | null, areasUrl?: string): DayStops {
  const [got, setGot] = useState<{id: string; stops: DayStop[] | null} | null>(null)
  const [tz, setTz] = useState(HOME_CLOCK)
  useEffect(() => {
    if (!id || !token) return
    let live = true
    void dayStops(id, token).then(r => { if (live) setGot({id, stops: r.ok && r.data.stops?.length ? r.data.stops : null}) })
    return () => { live = false }
  }, [id, token])
  const stops = got && got.id === id ? got.stops : undefined
  const [lat, lon] = stops?.[0].p ?? []
  useEffect(() => {
    if (!areasUrl || lat === undefined || lon === undefined) return
    let live = true
    loadEuAreas(areasUrl).then(areas => { if (live) setTz(zoneAt([lat, lon], areas)) }, () => {})
    return () => { live = false }
  }, [areasUrl, lat, lon])
  const correct = useCallback(async (at: number, kind: StopKind | null) => {
    if (!id || !token || !stops) return false
    // another day may be on the card by the time the server answers
    const put = (next: DayStop[]) => setGot(g => g?.id === id ? {id, stops: next} : g)
    put(withKind(stops, at, kind))
    const r = await correctStop(id, at, kind, token)
    put(r.ok ? r.data.stops : stops)
    return r.ok
  }, [id, token, stops])
  return {stops, tz, correct}
}

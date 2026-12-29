// The stops of the person's own day as the day server tells them (day/stops.py): the words and minutes on the day's card.
// They never go into the day's picture.
import {useEffect, useState} from 'react'
import {format, STRINGS, type Lang} from '../i18n'
import {dayStops, type DayStop} from './client'

/** `about`: a second, smaller line. */
export interface StopRow { label: string; about?: string; value: string }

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

/** Lifts, then each hut in the order of the day, then the others. */
export function stopRows(stops: DayStop[], lang: Lang): StopRow[] {
  const t = STRINGS[lang], {lift, huts, wait, other} = split(stops)
  const total = (label: string, of: DayStop[], about?: string): StopRow[] => of.length > 0 ? [{label, about, value: stopTime(sum(of), lang)}] : []
  return [
    ...total(t['day.stops.lift'], lift, lift.length > 1 ? format(t['day.stops.longest'], {time: stopTime(Math.max(...lift.map(s => s.s)), lang)}) : undefined),
    ...huts.map(s => ({label: s.kind === 'toilet' ? t['day.stops.toilet'] : s.name || t['day.stops.hut'], value: stopTime(s.s, lang)})),
    ...total(t['day.stops.wait'], wait, t['day.stops.waitAbout']),
    ...total(t['day.stops.other'], other),
  ]
}

/** undefined: on their way. null: none to show (no stops, an older day server, the recording is gone, offline). */
export function useDayStops(id: string | null, token: string | null): DayStop[] | null | undefined {
  const [got, setGot] = useState<{id: string; stops: DayStop[] | null} | null>(null)
  useEffect(() => {
    if (!id || !token) return
    let live = true
    void dayStops(id, token).then(r => { if (live) setGot({id, stops: r.ok && r.data.stops?.length ? r.data.stops : null}) })
    return () => { live = false }
  }, [id, token])
  return got && got.id === id ? got.stops : undefined
}

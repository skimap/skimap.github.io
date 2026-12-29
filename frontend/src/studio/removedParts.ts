// The parts the automatic cleaning took off a ski day, as pure logic: their lines, which of them a tap means and what is said of one.
import type {FeatureCollection, LineString} from 'geojson'
import {format, type Lang, type StringKey} from '../i18n'
import type {Removed, RemovedPart, RemovedWhy} from './api'

type T = (key: StringKey) => string

export const WHY_TEXT = {
  lift: 'studio.removed.lift', flat: 'studio.removed.flat', slow: 'studio.removed.slow', short: 'studio.removed.short',
  road: 'studio.removed.road', jump: 'studio.removed.jump',
} as const satisfies Record<RemovedWhy, StringKey>

/** One line per part: `i` is its place in the list, `chosen` the one the card is about. */
export const removedLines = (parts: RemovedPart[], chosen: number | null): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: parts.map((p, i) => ({type: 'Feature', properties: {i, why: p.why, chosen: i === chosen},
    geometry: {type: 'LineString', coordinates: p.points.map(q => [q[1], q[0]])}})),
})

/** The parts under a tap in the order it goes through them: a lift is hardly ever the one that is meant, so lifts come last. */
export const tapOrder = (under: {i: number; why: string}[]): {id: string}[] =>
  [...under].sort((a, b) => Number(a.why === 'lift') - Number(b.why === 'lift') || a.i - b.i).map(p => ({id: String(p.i)}))

/** "640 m long, 95 m down" */
export function partSize(p: RemovedPart, lang: Lang, t: T): string {
  const n = (v: number) => Math.abs(v).toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB')
  const long = format(t('studio.removed.long'), {n: n(p.m)})
  return p.drop === 0 ? long : `${long}, ${format(t(p.drop > 0 ? 'studio.removed.down' : 'studio.removed.up'), {n: n(p.drop)})}`
}

/** What the card says while the parts are shown and none is chosen. */
export function removedText(r: Removed | null, t: T): string {
  if (!r) return t('studio.card.loading')
  const n = r.removed.length
  const found = n === 0 ? t('studio.removed.none') : n === 1 ? t('studio.removed.one') : format(t('studio.removed.many'), {n})
  return r.private ? `${found} ${t('studio.removed.private')}` : found
}

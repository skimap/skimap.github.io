// The picture of one ski day: the map with its track, the date and the day's numbers. No name of a person. It is made on
// the phone and goes only where the person sends it.
import {countKey, format, STRINGS, type Lang} from '../i18n'
import {drawFoot, fitText, PICTURE, PICTURE_COLORS, pictureCredits, startPicture, wholeNumber} from './areasPicture'
import type {MyUpload} from './client'
import {formatDate} from '../map/descents'
import {shortName} from './myAreas'
import type {DaySummary} from './summary'

/** The map's part of the picture. */
export const DAY_MAP_PART = {w: 1080, h: 800}

export type ShownDay = Pick<MyUpload, 'id' | 'added' | 'date' | 'resort' | 'km'>
export type DayNumbers = Pick<DaySummary, 'descents' | 'totalDrop' | 'steepest'>
export interface DayStat { label: string; value: string; unit: string }

/** The four numbers of a day, on its card and in its picture. The distance is the one the list of days shows. */
export function dayStats(day: Pick<ShownDay, 'km'>, n: DayNumbers, lang: Lang): DayStat[] {
  const t = STRINGS[lang]
  return [
    {label: t[countKey(n.descents, 'day.stat.descentsOne', 'day.stat.descents')], value: wholeNumber(n.descents, lang), unit: ''},
    {label: t['day.stat.drop'], value: wholeNumber(n.totalDrop, lang), unit: 'm'},
    {label: t['day.stat.distance'], value: day.km.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB', {maximumFractionDigits: 1}), unit: 'km'},
    {label: t['day.stat.steepest'], value: wholeNumber(n.steepest, lang), unit: '%'},
  ]
}

export interface DayPictureTexts { title: string; /** Only a known day of skiing, never the day of adding. */ date: string | null; stats: [string, string][]; site: string; credits: string[] }

export function dayPictureTexts(day: ShownDay, n: DayNumbers, lang: Lang): DayPictureTexts {
  return {
    title: day.resort ? shortName(day.resort) : STRINGS[lang]['day.pictureTitle'],
    date: day.date ? formatDate(day.date, lang) : null,
    stats: dayStats(day, n, lang).map(s => [s.unit ? format('{value} {unit}', {value: s.value, unit: s.unit}) : s.value, s.label]),
    site: 'siterkep.hu',
    credits: pictureCredits(lang),
  }
}

/** Room between the track and the picture's edge, in the map's px (as in preview.ts, less half the line). */
const EDGE = 8
/** The map's pixels are stretched at most this much: on a laptop the track is a small part of the screen. */
const MAX_STRETCH = 1.5

/** The piece of the map (`view`, px; `ratio` of its pixels to them) around the track, in the picture's shape; null when
 *  the track is not whole on the screen. */
export function dayCrop(track: [number, number][], view: {w: number; h: number}, ratio: number): {x: number; y: number; w: number; h: number} | null {
  if (track.length === 0) return null
  const aspect = DAY_MAP_PART.w / DAY_MAP_PART.h
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of track) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const need = Math.max(x1 - x0 + 2 * EDGE, (y1 - y0 + 2 * EDGE) * aspect)
  const w = Math.min(view.w, view.h * aspect, Math.max(need, DAY_MAP_PART.w / (ratio * MAX_STRETCH))), h = w / aspect
  if (need > w + 0.5 || x0 < 0 || y0 < 0 || x1 > view.w || y1 > view.h) return null
  const place = (mid: number, size: number, room: number) => Math.max(0, Math.min(room - size, mid - size / 2))
  return {x: place((x0 + x1) / 2, w, view.w), y: place((y0 + y1) / 2, h, view.h), w, h}
}

export const dayPictureName = (day: ShownDay): string => `siterkep-${day.date ?? 'day'}.png`

/** Where the four numbers stand: the first is short, the last has the longest words. */
const COLUMNS = [0, 0.15, 0.41, 0.67]

export function drawDayPicture(image: HTMLCanvasElement, day: ShownDay, n: DayNumbers, lang: Lang): Promise<Blob | null> {
  const x = dayPictureTexts(day, n, lang), {canvas, c, font} = startPicture()
  if (!c) return Promise.resolve(null)
  const PAD = 56, TOP = 190, width = PICTURE.w - 2 * PAD, under = TOP + DAY_MAP_PART.h
  c.fillStyle = PICTURE_COLORS.ink; font(68, 800)
  c.fillText(fitText(c, x.title, width), PAD, x.date ? 104 : 126)
  if (x.date) { c.fillStyle = PICTURE_COLORS.ink2; font(36, 500); c.fillText(x.date, PAD, 158) }
  c.drawImage(image, 0, TOP, DAY_MAP_PART.w, DAY_MAP_PART.h)
  x.stats.forEach(([value, label], i) => {
    const left = PAD + COLUMNS[i] * width, room = ((COLUMNS[i + 1] ?? 1) - COLUMNS[i]) * width - 14
    c.fillStyle = PICTURE_COLORS.ink; font(52, 800); c.fillText(fitText(c, value, room), left, under + 92)
    c.fillStyle = PICTURE_COLORS.ink2; font(27, 500); c.fillText(fitText(c, label, room), left, under + 134)
  })
  c.fillStyle = PICTURE_COLORS.line; c.fillRect(PAD, under + 200, width, 2)
  drawFoot(c, x.site, x.credits)
  return new Promise(done => canvas.toBlob(done, 'image/png'))
}

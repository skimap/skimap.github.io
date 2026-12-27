// The picture of "Síterepeim": the map with the dots, the totals and the names. No dates and no tracks. It is made on
// the phone and goes only where the person sends it.
import {countKey, format, STRINGS, type Lang} from '../i18n'
import {dotRadius, labelCorner, type MyAreas, placeLabels, shortName} from './myAreas'

export const PICTURE = {w: 1080, h: 1350}
/** The map's part of the picture. */
export const MAP_PART = {w: 1080, h: 720}
/** The places for names; with more areas the last one says how many are left out. */
const MAX_NAMES = 12
/** The light theme's colours (index.css): the picture looks the same whatever the phone's theme is. */
export const PICTURE_COLORS = {ink: '#141a26', ink2: '#4a5263', accent: '#1d73d8', paper: '#ffffff', line: '#dfe4ec'}
const {ink: INK, ink2: INK_2, accent: ACCENT, paper: PAPER, line: LINE} = PICTURE_COLORS
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

/** Everybody the map in a picture is made of, in two lines: the same people as in map/style.ts. */
export const PICTURE_CREDITS = ['Protomaps · © OpenStreetMap · Copernicus DEM © DLR, Airbus', 'OpenSkiData · Skimap.org · Who’s On First · © Mapterhorn'] as const

export interface PictureTexts { title: string; totals: [string, string][]; names: string[]; site: string; credits: string[] }

export const wholeNumber = (n: number, lang: Lang) => Math.round(n).toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB')
export const pictureCredits = (lang: Lang): string[] => [`${STRINGS[lang]['areas.map']}: ${PICTURE_CREDITS[0]}`, PICTURE_CREDITS[1]]

export function pictureTexts(mine: MyAreas, lang: Lang): PictureTexts {
  const t = STRINGS[lang], n = mine.areas.length
  const kept = n > MAX_NAMES ? MAX_NAMES - 1 : n
  return {
    title: t['areas.pictureTitle'],
    totals: [[wholeNumber(n, lang), t[countKey(n, 'areas.wordOne', 'areas.word')]], [wholeNumber(mine.days, lang), t[countKey(mine.days, 'areas.dayWordOne', 'areas.dayWord')]], [wholeNumber(mine.km, lang), 'km']],
    names: [...mine.areas.slice(0, kept).map(a => shortName(a.name)), ...(kept < n ? [format(t['areas.more'], {n: n - kept})] : [])],
    site: 'siterkep.hu',
    credits: pictureCredits(lang),
  }
}

/** The map as it was drawn (`image`, already in the shape of MAP_PART) and where the dots lie on it, in its px. */
export interface MapShot { image: HTMLCanvasElement; dots: {x: number; y: number; days: number; name: string}[] }

/** `text`, shortened with "…" until it is at most `room` wide. */
export function fitText(c: CanvasRenderingContext2D, text: string, room: number): string {
  if (c.measureText(text).width <= room) return text
  let s = text
  while (s.length > 1 && c.measureText(`${s}…`).width > room) s = s.slice(0, -1)
  return `${s.trimEnd()}…`
}

/** An empty picture, and what sets its font. */
export function startPicture() {
  const canvas = document.createElement('canvas')
  canvas.width = PICTURE.w; canvas.height = PICTURE.h
  const c = canvas.getContext('2d')
  if (c) {
    c.fillStyle = PAPER
    c.fillRect(0, 0, PICTURE.w, PICTURE.h)
    c.textBaseline = 'alphabetic'
  }
  return {canvas, c, font: (px: number, weight = 600) => { if (c) c.font = `${weight} ${px}px ${FONT}` }}
}

const PAD = 56

/** The site's name and the map's sources, along the lower edge. */
export function drawFoot(c: CanvasRenderingContext2D, site: string, credits: string[]): void {
  c.fillStyle = ACCENT; c.font = `800 36px ${FONT}`; c.fillText(site, PAD, PICTURE.h - 46)
  c.fillStyle = INK_2; c.font = `400 17px ${FONT}`; c.textAlign = 'right'
  credits.forEach((line, i) => c.fillText(line, PICTURE.w - PAD, PICTURE.h - 70 + i * 24))
}

export function drawPicture(shot: MapShot, mine: MyAreas, lang: Lang): Promise<Blob | null> {
  const x = pictureTexts(mine, lang), {canvas, c, font} = startPicture()
  if (!c) return Promise.resolve(null)
  const TOP = 150
  c.fillStyle = INK; font(68, 800)
  c.fillText(x.title, PAD, 104)
  c.drawImage(shot.image, 0, TOP, MAP_PART.w, MAP_PART.h)

  // the dots, twice as big as on the phone
  const k = MAP_PART.w / shot.image.width, S = 2
  font(28, 700)
  const dots = shot.dots.map(d => ({...d, x: d.x * k, y: d.y * k, r: dotRadius(d.days) * S, w: c.measureText(d.name).width + 8, h: 34}))
  const sides = placeLabels(dots, MAP_PART.w, MAP_PART.h)
  dots.forEach((d, i) => {
    const side = sides[i]
    if (!side) return
    const [left, top] = labelCorner(d, side)
    c.lineJoin = 'round'; c.lineWidth = 8; c.strokeStyle = PAPER; c.fillStyle = INK
    c.strokeText(d.name, left + 4, TOP + top + 27)
    c.fillText(d.name, left + 4, TOP + top + 27)
  })
  c.textAlign = 'center'
  for (const d of [...dots].reverse()) {
    c.beginPath(); c.arc(d.x, TOP + d.y, d.r, 0, 2 * Math.PI)
    c.fillStyle = ACCENT; c.fill()
    c.lineWidth = 5; c.strokeStyle = PAPER; c.stroke()
    c.fillStyle = PAPER; font(28, 700); c.textBaseline = 'middle'
    c.fillText(String(d.days), d.x, TOP + d.y + 2)
    c.textBaseline = 'alphabetic'
  }

  // the totals, in three columns
  const under = TOP + MAP_PART.h, col = (PICTURE.w - 2 * PAD) / 3
  c.textAlign = 'left'
  x.totals.forEach(([value, word], i) => {
    c.fillStyle = INK; font(72, 800); c.fillText(value, PAD + i * col, under + 92)
    c.fillStyle = INK_2; font(32, 500); c.fillText(fitText(c, word, col - 16), PAD + i * col, under + 136)
  })
  c.fillStyle = LINE; c.fillRect(PAD, under + 164, PICTURE.w - 2 * PAD, 2)

  // the names, in two columns read downwards; few of them stand bigger
  const big = x.names.length <= 6, rows = big ? 3 : 6, step = big ? 58 : 34, size = big ? 36 : 27
  x.names.forEach((name, i) => {
    c.fillStyle = INK; font(size, 600)
    c.fillText(fitText(c, name, (PICTURE.w - 3 * PAD) / 2), PAD + Math.floor(i / rows) * (PICTURE.w - PAD) / 2, under + (big ? 222 : 208) + (i % rows) * step)
  })

  drawFoot(c, x.site, x.credits)
  return new Promise(done => canvas.toBlob(done, 'image/png'))
}

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** The phone's share window; where pictures cannot be shared, or it refuses, the picture is saved as a file. */
export async function sharePicture(blob: Blob, name: string, save: (blob: Blob, name: string) => void = saveFile): Promise<'shared' | 'saved' | 'cancelled'> {
  const files = [new File([blob], name, {type: blob.type})]
  if (typeof navigator.share === 'function' && navigator.canShare?.({files})) {
    try {
      await navigator.share({files})
      return 'shared'
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled'
    }
  }
  save(blob, name)
  return 'saved'
}

// The visitor's own day drawn on the map before anything is sent. Source `day-preview`, layer
// `day-preview-line`, in the steepness colours (steepness.ts). It is a plain map layer, so a pinch or drag on it reaches only the map.
import type maplibregl from 'maplibre-gl'
import type {Feature, FeatureCollection, LineString} from 'geojson'
import type {Part} from './clean'
import {steepRuns} from './steepness'
import {PANEL_GAP} from '../components/chromeLayout'
import {fitOptions} from '../map/bearing'
import {clearOf, covered} from '../ui/freeMap'
import {canGrow, growLines} from '../map/growLine'

export const SOURCE = 'day-preview'
export const LAYER = 'day-preview-line'
/** A white band under the line, so it never blends into the runs of the map. */
export const CASING_LAYER = 'day-preview-casing'
/** MapLibre paint cannot read CSS variables, so the casing is a literal white. */
const CASING_COLOR = '#ffffff'
const WIDTH = 4
const CASING_WIDTH = 8
/** A day draws itself in this time: more runs take longer, a full day still ends soon. */
const growMs = (runs: number) => Math.min(2600, 1000 + 200 * runs)

export function partsGeoJSON(parts: Part[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = parts.flatMap(p => steepRuns(p.points)).map(r => ({
    type: 'Feature', properties: {color: r.color},
    geometry: {type: 'LineString', coordinates: r.coords},
  }))
  return {type: 'FeatureCollection', features}
}

/** `shown` false: the line is there but not seen, while it draws itself over the map. */
function draw(map: maplibregl.Map, parts: Part[], shown: boolean) {
  if (map.getSource(SOURCE)) return
  map.addSource(SOURCE, {type: 'geojson', data: partsGeoJSON(parts)})
  const seen = {'line-opacity': shown ? 1 : 0, 'line-opacity-transition': {duration: 0}}
  map.addLayer({id: CASING_LAYER, type: 'line', source: SOURCE,
    layout: {'line-cap': 'round', 'line-join': 'round'},
    paint: {'line-color': CASING_COLOR, 'line-width': CASING_WIDTH, ...seen}})
  map.addLayer({id: LAYER, type: 'line', source: SOURCE,
    layout: {'line-cap': 'round', 'line-join': 'round'},
    paint: {'line-color': ['get', 'color'], 'line-width': WIDTH, ...seen}})
}

function erase(map: maplibregl.Map) {
  try {
    if (map.getLayer(LAYER)) map.removeLayer(LAYER)
    if (map.getLayer(CASING_LAYER)) map.removeLayer(CASING_LAYER)
    if (map.getSource(SOURCE)) map.removeSource(SOURCE)
  } catch { /* the map is already gone */ }
}

/** Space kept around the fitted track: phones leave half the screen for the sheet; wide screens pad evenly (the top
 * clears the search). A docked panel on the right (`rightPanel` px wide) is kept clear, with a margin. */
export function fitPadding(wide: boolean, height: number, rightPanel = 0): {top: number; left: number; right: number; bottom: number} {
  return wide ? {top: 90, left: 60, right: rightPanel > 0 ? rightPanel + PANEL_GAP : 60, bottom: 60} : {top: 90, left: 30, right: 30, bottom: Math.round(height * 0.5)}
}

/** What a day's card and picture ask of the first view: the card over the map's lower part (`bottom` px, 0 where it stands
 *  beside the track), and the picture's shape (width over height), so that the whole track fits into it. */
export interface Frame { bottom: number; aspect: number }
/** Room between the track and the picture's edge, in the map's px. */
const FRAME_EDGE = 14

/** `pad`, with more on both sides where the free piece of the map is wider or higher than a picture of this shape can show. */
export function frameFor(pad: {top: number; left: number; right: number; bottom: number}, aspect: number, width: number, height: number) {
  const x = Math.max(0, width - pad.left - pad.right - (Math.min(width, height * aspect) - 2 * FRAME_EDGE)) / 2
  const y = Math.max(0, height - pad.top - pad.bottom - (Math.min(height, width / aspect) - 2 * FRAME_EDGE)) / 2
  return {top: pad.top + y, left: pad.left + x, right: pad.right + x, bottom: pad.bottom + y}
}

/** Fits the view to the parts, above the sheet and beside a docked right panel of `rightPanel` px. */
export function fitParts(map: maplibregl.Map, parts: Part[], rightPanel = 0, frame?: Frame, duration = 600): void {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of parts) for (const pt of p.points) {
    w = Math.min(w, pt[1]); e = Math.max(e, pt[1]); s = Math.min(s, pt[0]); n = Math.max(n, pt[0])
  }
  if (!Number.isFinite(w)) return
  try {
    const {innerWidth, innerHeight} = window
    const wide = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 640px)').matches
    const base = fitPadding(wide, innerHeight, rightPanel)
    const pad = clearOf(frame && frame.bottom > 0 ? {...base, bottom: frame.bottom + 16} : base,
      typeof document === 'undefined' ? {top: 0, left: 0} : covered(), innerWidth, innerHeight)
    map.fitBounds([[w, s], [e, n]], fitOptions(map, {padding: frame ? frameFor(pad, frame.aspect, innerWidth, innerHeight) : pad, maxZoom: 15, duration}))
  } catch { /* a map that cannot fit stays where it is */ }
}

/** The track is seen on the map: its layer is there and no longer draws itself. */
export const lineShown = (map: Pick<maplibregl.Map, 'getLayer' | 'getPaintProperty'>): boolean =>
  !!map.getLayer(LAYER) && map.getPaintProperty(LAYER, 'line-opacity') === 1

/** Shows the parts on the map, drawn run after run from the top of each, and fits the view to them (above the sheet, beside a docked right panel of
 * `rightPanel` px). Returns the remover. */
export function showPreview(map: maplibregl.Map, parts: Part[], rightPanel = 0, frame?: Frame): () => void {
  let shown = !canGrow()
  const redraw = () => { try { draw(map, parts, shown) } catch { /* style not ready: styledata comes */ } }
  const show = () => {
    shown = true
    for (const id of [CASING_LAYER, LAYER]) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', 1)
  }
  redraw()
  map.on('styledata', redraw) // a layer switch replaces the style and drops the source
  fitParts(map, parts, rightPanel, frame)
  const stop = shown ? null : growLines(map, {
    lines: parts.flatMap(p => steepRuns(p.points)).map(r => ({...r, round: true})),
    width: WIDTH, casing: CASING_WIDTH, ms: growMs(parts.length), done: show,
    ready: () => !!map.getSource(SOURCE) && map.isSourceLoaded(SOURCE),
  })
  return () => { stop?.(); map.off('styledata', redraw); erase(map) }
}

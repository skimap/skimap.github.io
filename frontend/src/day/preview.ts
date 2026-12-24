// The visitor's own day drawn on the map before anything is sent. Source `day-preview`, layer
// `day-preview-line`. It is a plain map layer, so a pinch or drag on it reaches only the map.
import type maplibregl from 'maplibre-gl'
import type {Feature, FeatureCollection, LineString} from 'geojson'
import type {Part} from './clean'
import {PANEL_GAP} from '../components/chromeLayout'
import {fitOptions} from '../map/bearing'
import {canGrow, growLines, type LonLat} from '../map/growLine'

export const SOURCE = 'day-preview'
export const LAYER = 'day-preview-line'
/** A white band under the line, so it never blends into a blue run. */
export const CASING_LAYER = 'day-preview-casing'
/** MapLibre paint cannot read CSS variables, so the casing is a literal white (like accentHex). */
const CASING_COLOR = '#ffffff'
const FALLBACK = '#1d73d8'
const WIDTH = 4
const CASING_WIDTH = 8
/** A day draws itself in this time: more runs take longer, a full day still ends soon. */
const growMs = (runs: number) => Math.min(2600, 1000 + 200 * runs)

/** The accent colour as a hex string: MapLibre cannot read CSS variables. */
export function accentHex(): string {
  if (typeof document === 'undefined') return FALLBACK
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  if (/^#[0-9a-f]{6}$/i.test(v)) return v
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + [...v.slice(1)].map(c => c + c).join('')
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v)
  if (m) return '#' + [m[1], m[2], m[3]].map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')
  return FALLBACK
}

export function partsGeoJSON(parts: Part[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = parts.map(p => ({
    type: 'Feature', properties: {},
    geometry: {type: 'LineString', coordinates: p.points.map(pt => [pt[1], pt[0]])},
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
    paint: {'line-color': accentHex(), 'line-width': WIDTH, ...seen}})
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

/** Shows the parts on the map, drawn run after run from the top of each, and fits the view to them (above the sheet, beside a docked right panel of
 * `rightPanel` px). Returns the remover. */
export function showPreview(map: maplibregl.Map, parts: Part[], rightPanel = 0): () => void {
  let shown = !canGrow()
  const redraw = () => { try { draw(map, parts, shown) } catch { /* style not ready: styledata comes */ } }
  const show = () => {
    shown = true
    for (const id of [CASING_LAYER, LAYER]) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', 1)
  }
  redraw()
  map.on('styledata', redraw) // a layer switch replaces the style and drops the source
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of parts) for (const pt of p.points) {
    w = Math.min(w, pt[1]); e = Math.max(e, pt[1]); s = Math.min(s, pt[0]); n = Math.max(n, pt[0])
  }
  if (Number.isFinite(w)) {
    try {
      map.fitBounds([[w, s], [e, n]], fitOptions(map, {padding: fitPadding(typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 640px)').matches, window.innerHeight, rightPanel), maxZoom: 15, duration: 600}))
    } catch { /* a map that cannot fit stays where it is */ }
  }
  const stop = shown ? null : growLines(map, {
    lines: parts.map(p => ({coords: p.points.map((pt): LonLat => [pt[1], pt[0]]), color: accentHex(), round: true})),
    width: WIDTH, casing: CASING_WIDTH, ms: growMs(parts.length), done: show,
    ready: () => !!map.getSource(SOURCE) && map.isSourceLoaded(SOURCE),
  })
  return () => { stop?.(); map.off('styledata', redraw); erase(map) }
}

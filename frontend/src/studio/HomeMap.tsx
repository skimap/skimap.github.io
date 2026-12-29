// The map of the studio's first page: a numbered dot where something waits, a small one for every other resort.
// The dots repeat the list beside the map, which is the one that keys and screen readers use.
import {useEffect, useRef} from 'react'
import maplibregl from 'maplibre-gl'
import type {Lang} from '../i18n'
import type {Manifest} from '../map/manifest'
import {newStudioMap, studioStyle, within, type Padding} from './StudioMap'

export interface Dot { resort: string; at: [number, number]; waiting: number }

interface Props {
  manifest: Manifest
  lang: Lang
  dots: Dot[]
  /** what covers the map's edges, asked when the view is fitted */
  padding: () => Padding
  /** a new value fits the view again, unless the person has moved the map since */
  refit: number
  onOpen: (resort: string) => void
}

/** The box around the resorts where something waits, else around all; null without any. */
export function homeBounds(dots: Dot[]): [number, number, number, number] | null {
  const of = dots.some(d => d.waiting > 0) ? dots.filter(d => d.waiting > 0) : dots
  if (of.length === 0) return null
  const lon = of.map(d => d.at[0]), lat = of.map(d => d.at[1])
  return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)]
}

export default function HomeMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  /** the person moved the map since it was last fitted */
  const moved = useRef(false)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    const {manifest, lang} = latest.current
    const map = newStudioMap(container.current!, studioStyle(manifest, lang, []))
    mapRef.current = map
    for (const type of ['dragstart', 'zoomstart'] as const) map.on(type, e => { if (e.originalEvent) moved.current = true })
    return () => { map.remove(); mapRef.current = null }
  }, [props.manifest, props.lang])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const markers = props.dots.map(d => {
      const el = document.createElement('button')
      el.type = 'button'; el.tabIndex = -1; el.title = d.resort
      el.setAttribute('aria-hidden', 'true')
      el.className = `studio-dot ${d.waiting > 0 ? 'studio-dot-waiting' : ''}`
      el.append(document.createElement('span'))
      if (d.waiting > 0) el.firstElementChild!.textContent = String(d.waiting)
      el.addEventListener('click', () => latest.current.onOpen(d.resort))
      return new maplibregl.Marker({element: el}).setLngLat(d.at).addTo(map)
    })
    return () => { for (const m of markers) m.remove() }
  }, [props.dots, props.manifest, props.lang])

  // Fitted when the places are known, and again only when they are other places.
  const box = homeBounds(props.dots)?.join()
  const fit = (duration: number) => {
    const map = mapRef.current
    if (map && box) map.fitBounds(box.split(',').map(Number) as [number, number, number, number],
      {padding: within(latest.current.padding(), map.getContainer().clientWidth, map.getContainer().clientHeight), maxZoom: 9, duration})
  }
  useEffect(() => { moved.current = false; fit(0) }, [box, props.manifest, props.lang]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!moved.current) fit(250) }, [props.refit]) // eslint-disable-line react-hooks/exhaustive-deps

  // isolate: the dots have a z-index of their own and must stay under the panel
  return <div ref={container} className="absolute inset-0 isolate [&_.maplibregl-ctrl-top-right]:top-2 md:[&_.maplibregl-ctrl-top-right]:max-w-[calc(100vw-416px)]" data-testid="home-map"/>
}

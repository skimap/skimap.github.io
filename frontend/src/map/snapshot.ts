// A picture of the map for sharing: the map alone, without anything about a person that is drawn on it.
import type maplibregl from 'maplibre-gl'

/** Friends, meeting points, pins, routes and ski days. */
export const PERSONAL_SOURCES = ['live', 'meet', 'marker', 'pins', 'route', 'route-other', 'route-avoid', 'split', 'day-preview']

/** The map's own marks for ski areas, and their names. */
export const AREA_BUBBLES = ['ski-areas-clusters', 'ski-areas-count', 'ski-areas-points', 'ski-areas-names', 'resort-names']

/** Hides them, but for the sources in `keep`, and the layers in `more`; returns what shows them again. */
export function hidePersonal(map: Pick<maplibregl.Map, 'getStyle' | 'getLayoutProperty' | 'setLayoutProperty'>, more: string[] = [], keep: string[] = []): () => void {
    const gone = PERSONAL_SOURCES.filter(s => !keep.includes(s))
    const ids = map.getStyle().layers
        .filter(l => (more.includes(l.id) || ('source' in l && gone.includes(l.source as string))) && map.getLayoutProperty(l.id, 'visibility') !== 'none')
        .map(l => l.id)
    for (const id of ids) map.setLayoutProperty(id, 'visibility', 'none')
    return () => { for (const id of ids) map.setLayoutProperty(id, 'visibility', 'visible') }
}

/** Takes the marks of the ski areas off the map until the remover is called, also when the layer changes meanwhile. */
export function hideBubbles(map: maplibregl.Map): () => void {
    const show = (seen: boolean) => {
        for (const id of AREA_BUBBLES) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== seen) map.setLayoutProperty(id, 'visibility', seen ? 'visible' : 'none')
    }
    const hide = () => { try { show(false) } catch { /* the style is loading: styledata comes */ } }
    hide()
    map.on('styledata', hide)
    return () => {
        map.off('styledata', hide)
        try { show(true) } catch { /* the map is already gone */ }
    }
}

/** The map as it is drawn now. `cut`: which part of it, in its CSS px, given once it is drawn; null: no picture. */
export function snapshot(map: maplibregl.Map, size: {w: number; h: number}, cut: () => {x: number; y: number; w: number; h: number} | null, hide: string[] = [], keep: string[] = []): Promise<HTMLCanvasElement | null> {
    return new Promise(done => {
        const back = hidePersonal(map, hide, keep)
        // The canvas can be read only in the frame that draws it.
        map.once('render', () => {
            const from = cut(), source = map.getCanvas(), px = source.width / map.getContainer().clientWidth
            const image = document.createElement('canvas')
            image.width = size.w; image.height = size.h
            const c = image.getContext('2d')
            if (from && c) {
                c.imageSmoothingQuality = 'high'
                c.drawImage(source, from.x * px, from.y * px, from.w * px, from.h * px, 0, 0, size.w, size.h)
            }
            back()
            done(from && c ? image : null)
        })
        map.triggerRepaint()
    })
}

/** Resolves when the map has drawn everything, or after `ms`. */
export const settled = (map: maplibregl.Map, ms: number) => new Promise<void>(done => {
    const timer = window.setTimeout(done, ms)
    map.once('idle', () => { window.clearTimeout(timer); done() })
})

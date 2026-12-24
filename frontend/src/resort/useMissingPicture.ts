import {useCallback, useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {sharePicture} from '../day/areasPicture'
import type {Lang, StringKey} from '../i18n'
import {AREA_BUBBLES, settled, snapshot} from '../map/snapshot'
import {drawMissing, MAP_PART, pictureBox} from './missingPicture'
import type {Resort} from './resorts'

/** Room around the runs in the picture, in the map's CSS px: more below, where the picture fades. */
const EDGE = 26, FADE = 40

export interface MissingPicture { url: string | null; busy: boolean; onMake: () => void; onShare: () => void }

/** The picture of a ski area's missing runs: made when asked, looked at, and then shared. `before`: the steepness map shows. */
export function useMissingPicture({map, resort, lang, before, toast}: {
    map: maplibregl.Map | null; resort: Resort | null; lang: Lang; before: () => void; toast: (key: StringKey) => void;
}): MissingPicture {
    const [made, setMade] = useState<{url: string; blob: Blob; slug: string} | null>(null)
    const [busy, setBusy] = useState(false)
    const slug = resort?.slug
    useEffect(() => () => { if (made) URL.revokeObjectURL(made.url) }, [made])
    useEffect(() => { setMade(null) }, [slug, lang])

    const onMake = useCallback(async () => {
        if (!map || !resort || busy) return
        setBusy(true)
        const view = {center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing()}
        try {
            before()
            const {clientWidth: w, clientHeight: h} = map.getContainer(), aspect = MAP_PART.w / MAP_PART.h
            const cut = {w: Math.min(w, h * aspect), h: Math.min(w / aspect, h), x: 0, y: 0}
            cut.x = (w - cut.w) / 2; cut.y = (h - cut.h) / 2
            const [west, south, east, north] = pictureBox(resort)
            const camera = map.cameraForBounds([[west, south], [east, north]], {bearing: 0, maxZoom: 15,
                padding: {left: cut.x + EDGE, right: cut.x + EDGE, top: cut.y + EDGE, bottom: cut.y + FADE}})
            if (!camera) throw new Error('no view')
            map.jumpTo({...camera, bearing: 0})
            await settled(map, 8000)
            const k = MAP_PART.w / cut.w
            let dots: {x: number; y: number; signed: 0 | 1 | 2 | null}[] = []
            const image = await snapshot(map, MAP_PART, () => {
                dots = (resort.missing ?? []).map(m => { const p = map.project(m.c); return {x: (p.x - cut.x) * k, y: (p.y - cut.y) * k, signed: m.signed} })
                return cut
            }, AREA_BUBBLES)
            const blob = image && await drawMissing(image, dots, resort, lang)
            if (!blob) throw new Error('no picture')
            setMade({url: URL.createObjectURL(blob), blob, slug: resort.slug})
        } catch {
            toast('areas.failed')
        } finally {
            map.jumpTo(view)
            setBusy(false)
        }
    }, [map, resort, busy, lang, before, toast])

    const onShare = useCallback(async () => {
        if (!made) return
        if (await sharePicture(made.blob, `siterkep-${made.slug}.png`) === 'saved') toast('areas.saved')
    }, [made, toast])

    return {url: made?.url ?? null, busy, onMake: () => void onMake(), onShare: () => void onShare()}
}

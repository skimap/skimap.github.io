import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {sharePicture} from '../day/areasPicture'
import type {Part} from '../day/clean'
import {DAY_MAP_PART, dayCrop, dayPictureName, type DayNumbers, drawDayPicture, type ShownDay} from '../day/dayPicture'
import {lineShown, SOURCE} from '../day/preview'
import type {Lang, StringKey} from '../i18n'
import {hideBubbles, settled, snapshot} from '../map/snapshot'

export const DAY_ASPECT = DAY_MAP_PART.w / DAY_MAP_PART.h

/** The map as it is drawn now, cut to the picture's shape around the track; null when the track is not whole on the screen. */
const shoot = (map: maplibregl.Map, parts: Part[]) => snapshot(map, DAY_MAP_PART, () => {
    const {clientWidth: w, clientHeight: h} = map.getContainer()
    const track = parts.flatMap(p => p.points).map((p): [number, number] => { const at = map.project([p[1], p[0]]); return [at.x, at.y] })
    return dayCrop(track, {w, h}, map.getCanvas().width / w)
}, [], [SOURCE])

/** The picture of the shown day. While its card is open the marks of the ski areas leave the map: they lie on the track. */
export function useDayPicture({map, day, parts, numbers, open, plain, lang, before, refit, toast}: {
    map: maplibregl.Map | null; day: ShownDay | null; parts: Part[] | null; numbers: DayNumbers | null; open: boolean;
    /** The map shows the steepness, the only layer a picture is made of; `before` switches to it. */
    plain: boolean; before: () => void;
    /** Brings the whole track back on the screen, at once. */
    refit: () => void;
    lang: Lang; toast: (key: StringKey) => void;
}) {
    const [busy, setBusy] = useState(false)
    // Taken as soon as the track is drawn: sharing has to follow the tap at once.
    const shot = useRef<HTMLCanvasElement | null>(null)

    useEffect(() => map && open && parts ? hideBubbles(map) : undefined, [map, open, parts])
    useEffect(() => { shot.current = null }, [parts])
    useEffect(() => {
        if (!map || !open || !parts || !plain || shot.current) return
        let live = true, taking = false
        const stop = () => { live = false; map.off('idle', take); map.off('movestart', onMove) }
        const onMove = (e: {originalEvent?: unknown}) => { if (e.originalEvent) stop() }
        const take = () => {
            if (taking || !lineShown(map)) return
            taking = true
            void shoot(map, parts).then(s => { if (live) { shot.current = s; stop() } })
        }
        map.on('idle', take)
        map.on('movestart', onMove)
        return stop
    }, [map, open, parts, plain])

    const share = useCallback(async () => {
        if (!map || !day || !parts || !numbers || busy) return
        setBusy(true)
        try {
            if (!shot.current) {
                before()
                refit()
                // a change of layer takes the track off for a moment
                for (let n = 0; n < 2 && !shot.current; n++) {
                    await settled(map, 4000)
                    if (lineShown(map)) shot.current = await shoot(map, parts)
                }
            }
            const blob = shot.current && await drawDayPicture(shot.current, day, numbers, lang)
            if (!blob) { toast('areas.failed'); return }
            if (await sharePicture(blob, dayPictureName(day)) === 'saved') toast('areas.saved')
        } catch {
            toast('areas.failed')
        } finally {
            setBusy(false)
        }
    }, [map, day, parts, numbers, busy, before, refit, lang, toast])

    return {busy, share}
}

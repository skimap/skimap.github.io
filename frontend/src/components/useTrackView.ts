// Shows one uploaded day on the map from the server's cleaned parts, for its owner or a site owner.
// It uses the day preview layer, so it is never on at the same time as a preview of a new day.
import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import type {Part, Pt} from '../day/clean'
import {uploadTrack} from '../day/client'
import {fitParts, showPreview, type Frame} from '../day/preview'
import {partsOf} from '../day/summary'

/** `frame`: the room the day's card takes, asked when the track arrives (undefined without a card). */
export function useTrackView(open: boolean, map: maplibregl.Map | null, token: string | null, rightPad = 0, frame?: () => Frame | undefined) {
    const [showing, setShowing] = useState<{id: string; parts: Part[]} | null>(null)
    const [failedId, setFailedId] = useState<string | null>(null)
    const asked = useRef<string | null>(null)
    // The width of a docked panel on the right, read when the track arrives so the fit leaves it clear.
    const pad = useRef({right: rightPad, frame})
    pad.current = {right: rightPad, frame}
    useEffect(() => { if (!open || !token) { setShowing(null); setFailedId(null); asked.current = null } }, [open, token])
    useEffect(() => {
        if (!open || !map || !showing) return
        return showPreview(map, showing.parts, pad.current.right, pad.current.frame?.())
    }, [open, map, showing])
    const toggle = useCallback(async (id: string) => {
        if (showing?.id === id) { setShowing(null); asked.current = null; return }
        if (!token) return
        asked.current = id
        setFailedId(null)
        const r = await uploadTrack(id, token)
        if (asked.current !== id) return // another day was asked for, or the sheet closed, meanwhile
        if (r.ok) setShowing({id, parts: partsOf(r.data.parts.map(p => p.points as Pt[]))})
        else setFailedId(id)
    }, [showing, token])
    const hide = useCallback(() => { setShowing(null); asked.current = null }, [])
    /** The whole track on the screen again, at once. */
    const refit = useCallback(() => { if (map && showing) fitParts(map, showing.parts, pad.current.right, pad.current.frame?.(), 0) }, [map, showing])
    return {showingId: showing?.id ?? null, parts: showing?.parts ?? null, failedId, toggle, hide, refit}
}

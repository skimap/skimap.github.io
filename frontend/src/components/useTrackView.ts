// Shows one uploaded day on the map from the server's cleaned parts, for its owner or a site owner.
// It uses the day preview layer, so it is never on at the same time as a preview of a new day.
import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import type {Part} from '../day/clean'
import {uploadTrack} from '../day/client'
import {showPreview} from '../day/preview'

export function useTrackView(open: boolean, map: maplibregl.Map | null, token: string | null, rightPad = 0) {
    const [showing, setShowing] = useState<{id: string; parts: Part[]} | null>(null)
    const [failedId, setFailedId] = useState<string | null>(null)
    const asked = useRef<string | null>(null)
    // The width of a docked panel on the right, read when the track arrives so the fit leaves it clear.
    const pad = useRef(rightPad)
    pad.current = rightPad
    useEffect(() => { if (!open || !token) { setShowing(null); setFailedId(null); asked.current = null } }, [open, token])
    useEffect(() => {
        if (!open || !map || !showing) return
        return showPreview(map, showing.parts, pad.current)
    }, [open, map, showing])
    const toggle = useCallback(async (id: string) => {
        if (showing?.id === id) { setShowing(null); asked.current = null; return }
        if (!token) return
        asked.current = id
        setFailedId(null)
        const r = await uploadTrack(id, token)
        if (asked.current !== id) return // another day was asked for, or the sheet closed, meanwhile
        if (r.ok) setShowing({id, parts: r.data.parts.map(p => ({points: p.points, drop: 0, length: 0}) as unknown as Part)})
        else setFailedId(id)
    }, [showing, token])
    const hide = useCallback(() => { setShowing(null); asked.current = null }, [])
    return {showingId: showing?.id ?? null, failedId, toggle, hide}
}

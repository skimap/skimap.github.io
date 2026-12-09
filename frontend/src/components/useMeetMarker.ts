import {useEffect, useRef} from 'react'
import type maplibregl from 'maplibre-gl'
import {useLang} from '../i18n'
import type {Meet} from '../live/client'
import {onMeetTap, setMeetMarker} from '../map/meetLayer'

/** Draws the group's meeting point as a flag, redraws it after a style change, and reports taps on it. */
export function useMeetMarker(map: maplibregl.Map | null, meet: Meet | null | undefined, onTap: () => void): void {
    const {t} = useLang();
    const untitled = t('meet.untitled');
    const tap = useRef(onTap);
    tap.current = onTap;

    // A style change can drop the flag, and the style may still be loading: try again on styledata.
    useEffect(() => {
        if (!map) return;
        const draw = () => { try { setMeetMarker(map, meet ?? null, untitled); } catch { /* style not ready: styledata comes */ } };
        const again = () => { if (meet && !map.getSource('meet')) draw(); };
        draw();
        map.on('styledata', again);
        return () => { map.off('styledata', again); };
    }, [map, meet, untitled]);

    useEffect(() => (map ? onMeetTap(map, () => tap.current()) : undefined), [map]);
}

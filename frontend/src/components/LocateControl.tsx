import {useCallback, useEffect, useRef, useState} from 'react'
import maplibregl, {GeolocateControl, Marker} from 'maplibre-gl'
import {StringKey, useLang} from '../i18n'
import {turningNorth} from '../map/bearing'
import {geoErrorKey, headingFrom, LocateMode, modeFor, OrientationLike, shouldRearm, triggersFor, WatchState} from '../map/locate'
import {positionFeed} from '../map/position'
import {toastMs} from '../ui/toastTime'
import {IconButton} from '../ui/Button'
import {LocateFilledIcon, LocateIcon} from '../ui/icons'

/** A wedge pointing up (north); the marker rotates it to the heading. */
function coneElement(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'pointer-events-none';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<svg width="72" height="72" viewBox="0 0 72 72" style="display:block">
        <defs><radialGradient id="locate-cone" cx="36" cy="36" r="34" gradientUnits="userSpaceOnUse">
            <stop offset="0.2" style="stop-color:var(--accent)" stop-opacity="0.55"/>
            <stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></radialGradient></defs>
        <path d="M36 36 L18 3 A34 34 0 0 1 54 3 Z" fill="url(#locate-cone)"/></svg>`;
    return el;
}

type OrientationEventLike = Event & OrientationLike;
type PermissionRequester = { requestPermission?: () => Promise<'granted' | 'denied'> };

const watchState = (c: GeolocateControl | null) => (c as unknown as { _watchState?: WatchState } | null)?._watchState;

/** "You are here": position (also without network, from GPS), following, and compass heading. */
export default function LocateControl({map, want, bottomPadding}: {
    map: maplibregl.Map | null;
    /** Route following needs the dot: when this turns true and the watch is off, start it as a tap would. */
    want?: boolean;
    /** Pixels the follow bar covers at the bottom; the only place map padding is set. */
    bottomPadding?: number;
}) {
    const {t} = useLang();
    const [mode, setMode] = useState<LocateMode>('off');
    const [message, setMessage] = useState<StringKey | null>(null);
    const geo = useRef<GeolocateControl | null>(null);
    const cone = useRef<Marker | null>(null);
    const heading = useRef<number | null>(null);
    const compassAsked = useRef(false);
    const timer = useRef<number>();
    const wantRef = useRef(!!want);
    wantRef.current = !!want;
    const denied = useRef(false); // the skier refused the position: do not start it again by ourselves

    const words = useRef(t);
    words.current = t;
    const say = useCallback((key: StringKey) => {
        setMessage(key);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setMessage(null), toastMs(words.current(key)));
    }, []);

    useEffect(() => {
        if (!map) return;
        const control = new GeolocateControl({
            positionOptions: {enableHighAccuracy: true, timeout: 15000},
            trackUserLocation: true,
            // The control's own fit keeps the turn; while the compass is bringing north back, it heads there too.
            fitBoundsOptions: {maxZoom: 15, get bearing() { return turningNorth(map) ? 0 : map.getBearing(); }},
        });
        map.addControl(control, 'bottom-right');
        // Our own 44 px button drives it.
        const own = map.getContainer().querySelector('.maplibregl-ctrl-geolocate')?.parentElement;
        if (own) own.style.display = 'none';
        geo.current = control;
        const marker = new Marker({element: coneElement(), rotationAlignment: 'map', pitchAlignment: 'map'});
        cone.current = marker;

        const placeCone = (lngLat: [number, number] | null) => {
            if (!lngLat || heading.current === null) {
                marker.remove();
                return;
            }
            marker.setLngLat(lngLat).setRotation(heading.current);
            if (!marker.getElement().isConnected) marker.addTo(map);
        };
        let last: [number, number] | null = null;
        // The button follows the control's own state, so it never disagrees with what a tap does.
        const sync = () => {
            const next = modeFor(watchState(control));
            setMode(next);
            if (next === 'off' || next === 'error') {
                last = null;
                placeCone(null);
            }
        };
        control.on('geolocate', (pos: GeolocationPosition) => {
            last = [pos.coords.longitude, pos.coords.latitude];
            positionFeed.push({at: [pos.coords.latitude, pos.coords.longitude], accuracy: pos.coords.accuracy, t: pos.timestamp});
            placeCone(last);
            sync();
        });
        control.on('error', (err: GeolocationPositionError) => {
            const key = geoErrorKey(err.code);
            denied.current = err.code === 1;
            positionFeed.fail(key); // the message below comes from the feed
            sync();
        });
        for (const ev of ['trackuserlocationstart', 'trackuserlocationend', 'userlocationlostfocus', 'userlocationfocus']) {
            control.on(ev, sync);
        }
        // Following a route needs the watch: if the control ends it, start it again.
        let rearm: number | undefined;
        control.on('trackuserlocationend', () => {
            window.clearTimeout(rearm);
            rearm = window.setTimeout(() => {
                if (!shouldRearm(watchState(control), wantRef.current, denied.current)) return;
                control.trigger();
            }, 0);
        });

        const onOrientation = (e: Event) => {
            heading.current = headingFrom(e as OrientationEventLike);
            placeCone(last);
        };
        const eventName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
        window.addEventListener(eventName, onOrientation);
        return () => {
            window.clearTimeout(rearm);
            window.removeEventListener(eventName, onOrientation);
            marker.remove();
            map.removeControl(control);
            geo.current = null;
        };
    }, [map]);

    useEffect(() => () => window.clearTimeout(timer.current), []);
    // Every position error, the control's or Go's own, shows the same message.
    useEffect(() => positionFeed.onError(say), [say]);

    useEffect(() => {
        const control = geo.current;
        if (!want || !control || !navigator.geolocation) return;
        denied.current = false;
        // from OFF this starts the watch; from BACKGROUND (the skier panned) it puts the camera back on the dot
        for (let i = triggersFor(watchState(control), true); i > 0; i--) control.trigger();
    }, [want, map]);

    // Padding is set only here, so the camera follow and fitBounds elsewhere see one source of truth.
    useEffect(() => {
        if (!map) return;
        // Marked as the control's own move: it takes any other for the skier's pan, and stops following.
        map.setPadding({top: 0, left: 0, right: 0, bottom: bottomPadding}, {geolocateSource: true});
        return () => {
            // the map may already be removed when the app unmounts
            try { map.setPadding({top: 0, left: 0, right: 0, bottom: 0}, {geolocateSource: true}); } catch { /* removed map */ }
        };
    }, [map, bottomPadding]);

    const onTap = async () => {
        if (!compassAsked.current) {
            compassAsked.current = true;
            // iPhones ask once, and only from a tap.
            const req = (window.DeviceOrientationEvent as unknown as PermissionRequester | undefined)?.requestPermission;
            if (req) {
                try {
                    if ((await req.call(window.DeviceOrientationEvent)) === 'denied') say('locate.compass');
                } catch {
                    // Not asked from a tap, or not supported: the position still works, say nothing.
                }
            }
        }
        if (!navigator.geolocation) {
            say('locate.unavailable');
            return;
        }
        const control = geo.current;
        if (!control) return;
        denied.current = false;
        // while following, a tap must not turn the watch off
        for (let i = triggersFor(watchState(control), wantRef.current); i > 0; i--) control.trigger();
    };

    const active = mode === 'follow' || mode === 'shown';
    return (
        <>
            <IconButton variant="map" label={t('locate')} pressed={active} onClick={onTap} testId="locate">
                {mode === 'follow' ? <LocateFilledIcon/> : <LocateIcon/>}
            </IconButton>
            {/* under the box of map controls: beside the button it would lie on the line that names the ski area */}
            {message && <span role="alert" className="absolute right-0 top-full mt-2 z-10 w-[min(280px,calc(100vw-5rem))] glass rounded-btn shadow-control text-ink text-footnote px-3 py-2">{t(message)}</span>}
        </>
    );
}

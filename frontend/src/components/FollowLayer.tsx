import {useCallback, useEffect, useRef, useState} from 'react'
import type {StringKey} from '../i18n'
import {positionFeed} from '../map/position'
import {barInfo, NO_FIX_S, OFF_S, MAX_ACC_M, onFix, onTick, startFollow, type Fix, type Follow, type RouteOk} from '../route/follow'
import type {LatLon} from '../route/graph'
import FollowBar from './FollowBar'

const ARRIVED_MS = 4000
/** Space kept between the bar and the dot, on top of the bar's own height. */
const BAR_GAP = 16

interface FollowLayerProps {
    /** The planned route being followed; null when there is no way from here. */
    route: RouteOk | null;
    to: LatLon | null;
    /** The bar is shown only while no sheet is on top; the watching goes on either way. */
    showBar: boolean;
    /** The latest fix seen before Go, so a skier standing still is not left waiting. */
    lastFix: Fix | null;
    /** Plan again from here. */
    onReroute: (at: LatLon) => void;
    onOpen: () => void;
    onStop: () => void;
    onError: (key: StringKey) => void;
    /** Pixels at the bottom the bar covers (0 when it is not shown). */
    onHeight: (px: number) => void;
}

/** Follows a route while mounted: reads the position feed, ticks the clock, re-routes, ends on arrival.
 * It holds the per-fix state itself, so a fix re-renders the bar and nothing above it. */
export default function FollowLayer({route, to, showBar, lastFix, onReroute, onOpen, onStop, onError, onHeight}: FollowLayerProps) {
    const [follow, setFollow] = useState<Follow>(startFollow);
    const [now, setNow] = useState(() => Date.now());
    const state = useRef(follow);
    const live = useRef({route, to, onReroute, onStop, onError});
    live.current = {route, to, onReroute, onStop, onError};
    // The newest usable fix, and when we last asked for a route (never more often than OFF_S).
    const latest = useRef<Fix | null>(null);
    const askedAt = useRef<number | null>(null);
    // The route we were given at Go may start somewhere else: the first fix plans from the skier.
    const fromHere = useRef(false);
    const asked = useRef(false);

    const reroute = useCallback((at: LatLon, when: number) => {
        askedAt.current = when;
        live.current.onReroute(at);
    }, []);
    const canAsk = (when: number) => askedAt.current === null || when - askedAt.current >= OFF_S * 1000;

    // A new route (Go, a re-route) starts progress afresh. "No way" keeps the follow state for the retry.
    useEffect(() => {
        if (!route) return;
        state.current = startFollow();
        // planned from a fix: that fix is where we are, so the bar needn't wait for the next one
        if (asked.current) {
            fromHere.current = true;
            const fix = latest.current, dest = live.current.to;
            if (fix && dest) state.current = onFix(route, state.current, fix, dest);
        }
        setFollow(state.current);
    }, [route]);

    const handle = useCallback((fix: Fix) => {
        if (fix.accuracy > MAX_ACC_M) return;
        latest.current = fix;
        const {route: r, to: dest} = live.current;
        if (!fromHere.current && !asked.current) {
            asked.current = true;
            reroute(fix.at, Date.now());
            return;
        }
        if (!r || !dest) return;
        state.current = onFix(r, state.current, fix, dest);
        setFollow(state.current);
    }, [reroute]);

    useEffect(() => {
        const off = positionFeed.subscribe(handle);
        const offErr = positionFeed.onError(key => live.current.onError(key));
        if (lastFix && Date.now() - lastFix.t < NO_FIX_S * 1000) handle(lastFix);
        return () => { off(); offErr(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handle]);

    // One interval: the clock for the bar, off-route re-routes and the retry after "no way".
    useEffect(() => {
        const id = window.setInterval(() => {
            const t = Date.now();
            setNow(t);
            const fix = latest.current;
            if (!fix || !asked.current) return;
            if (t - fix.t >= NO_FIX_S * 1000) return; // waiting for position: nothing to plan from
            if (!live.current.route) {
                if (canAsk(t)) reroute(fix.at, t);
                return;
            }
            if (onTick(state.current, t).reroute && canAsk(t)) reroute(fix.at, t);
        }, 1000);
        return () => window.clearInterval(id);
    }, [reroute]);

    // Arrived: say so for a moment, then stop. The route stays drawn and its sheet opens.
    useEffect(() => {
        if (!follow.arrived) return;
        const id = window.setTimeout(() => live.current.onStop(), ARRIVED_MS);
        return () => window.clearTimeout(id);
    }, [follow.arrived]);

    // Keep the screen on while following; a hidden page loses the lock, so ask again when it returns.
    useEffect(() => {
        let lock: WakeLockSentinel | null = null;
        let gone = false;
        const ask = () => {
            navigator.wakeLock?.request('screen').then(l => { if (gone) void l.release().catch(() => {}); else lock = l; }, () => {});
        };
        const onVisible = () => { if (document.visibilityState === 'visible') ask(); };
        ask();
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', onVisible);
            void lock?.release().catch(() => {});
        };
    }, []);

    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = box.current;
        if (!showBar || !el) { onHeight(0); return; }
        const report = () => onHeight(el.offsetHeight + BAR_GAP);
        report();
        if (typeof ResizeObserver === 'undefined') return () => onHeight(0);
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => { ro.disconnect(); onHeight(0); };
    }, [showBar, onHeight]);

    if (!showBar) return null;
    return (
        <div ref={box} className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]">
            <FollowBar info={route ? barInfo(route, follow, now) : null} noWay={route === null} onOpen={onOpen} onStop={onStop}/>
        </div>
    );
}

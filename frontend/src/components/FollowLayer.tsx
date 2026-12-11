import {useEffect, useRef, useState} from 'react'
import {setFollowing} from '../offline/following'
import {positionFeed} from '../map/position'
import {barInfo, NO_FIX_S, type Fix, type RouteOk} from '../route/follow'
import {createFollowDriver, type Action} from '../route/followDriver'
import {createWakeLock} from '../route/wakeLock'
import type {LatLon} from '../route/graph'
import FollowBar from './FollowBar'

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
    /** Pixels at the bottom the bar covers (0 when it is not shown). */
    onHeight: (px: number) => void;
    /** Time left on the route, after each route or follow change; null when there is no route. */
    onProgress?: (p: {timeLeft: number; at: number} | null) => void;
}

/** Follows a route while mounted: reads the position feed, ticks the clock, re-routes, ends on arrival.
 * It holds the per-fix state itself, so a fix re-renders the bar and nothing above it. */
export default function FollowLayer({route, to, showBar, lastFix, onReroute, onOpen, onStop, onHeight, onProgress}: FollowLayerProps) {
    const driver = useRef(createFollowDriver()).current;
    const [follow, setFollow] = useState(driver.follow);
    const [now, setNow] = useState(() => Date.now());
    const live = useRef({onReroute, onStop});
    live.current = {onReroute, onStop};
    const progress = useRef(onProgress);
    progress.current = onProgress;
    const run = (actions: Action[]) => {
        setFollow(driver.follow);
        for (const a of actions) {
            if (a.type === 'reroute') live.current.onReroute(a.at);
            else live.current.onStop();
        }
    };

    useEffect(() => { setFollowing(true); return () => setFollowing(false); }, []);
    useEffect(() => { run(driver.setRoute(route, to, Date.now())); }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const t = Date.now();
        progress.current?.(route ? {timeLeft: barInfo(route, follow, t).timeLeft, at: t} : null);
    }, [route, follow]);

    useEffect(() => {
        const off = positionFeed.subscribe(fix => run(driver.fix(fix, Date.now())));
        const offErr = positionFeed.onError(key => run(driver.error(key)));
        if (lastFix && Date.now() - lastFix.t < NO_FIX_S * 1000) run(driver.fix(lastFix, Date.now()));
        return () => { off(); offErr(); };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // One interval: the clock for the bar, off-route re-routes, the retry after "no way", and the end after arrival.
    useEffect(() => {
        const id = window.setInterval(() => {
            const t = Date.now();
            setNow(t);
            run(driver.tick(t));
        }, 1000);
        return () => window.clearInterval(id);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Keep the screen on while following; a hidden page loses the lock, so ask again when it returns.
    useEffect(() => {
        const lock = createWakeLock(navigator);
        const onVisible = () => { if (document.visibilityState === 'visible') { lock.released(); lock.acquire(); } };
        lock.acquire();
        document.addEventListener('visibilitychange', onVisible);
        return () => { document.removeEventListener('visibilitychange', onVisible); lock.release(); };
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
    const after = route ? route.steps[Math.min(follow.step, route.steps.length - 1) + 2] ?? null : null;
    return (
        <div ref={box} className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]">
            <FollowBar info={route ? barInfo(route, follow, now) : null} after={after} noWay={route === null} onOpen={onOpen} onStop={onStop}/>
        </div>
    );
}

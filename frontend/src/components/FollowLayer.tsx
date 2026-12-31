import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react'
import {setFollowing} from '../offline/following'
import {positionFeed} from '../map/position'
import {barInfo, NO_FIX_S, stopsPassed, type Fix, type RouteOk} from '../route/follow'
import {createFollowDriver, type Action} from '../route/followDriver'
import {createWakeLock} from '../route/wakeLock'
import type {LatLon} from '../route/graph'
import {createPaceMeter} from '../route/paceMeter'
import {noteToday, todayFactor, type Pace} from '../day/pace'
import FollowBar from './FollowBar'
import {useBarHeight} from './useBarHeight'
import {useBarMotion} from './useBarMotion'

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
    /** What the route's stops are called, in their order. */
    stopNames?: string[];
    /** Plan again from here; `passed`: how many of the route's stops lie behind; `until`: when the break that has begun
     *  there ends (ms). */
    onReroute: (at: LatLon, passed: number, until: number | null) => void;
    onOpen: () => void;
    onStop: () => void;
    /** Instead of onStop when the guidance ended because the person is there. */
    onArrived?: () => void;
    /** Pixels at the bottom the bar covers (0 when it is not shown). */
    onHeight: (px: number) => void;
    /** CSS bottom when the bar must clear the sun panel; unset keeps its own place. */
    bottom?: string;
    /** Time left on the route, after each route or follow change; null when there is no route. */
    onProgress?: (p: {timeLeft: number; at: number} | null) => void;
    /** The person's own speed, when the route was planned with it: today's skiing then corrects the time left. */
    pace?: Pace | null;
    /** Stands over the bar and counts in its height. */
    above?: ReactNode;
}

/** Follows a route while mounted: reads the position feed, ticks the clock, re-routes, ends on arrival.
 * It holds the per-fix state itself, so a fix re-renders the bar and nothing above it. */
export default function FollowLayer({route, to, stopNames = [], showBar, lastFix, onReroute, onOpen, onStop, onArrived, onHeight, bottom, onProgress, pace = null, above}: FollowLayerProps) {
    const driver = useRef(createFollowDriver()).current;
    const [follow, setFollow] = useState(driver.follow);
    const [now, setNow] = useState(() => Date.now());
    const live = useRef({onReroute, onStop, onArrived});
    live.current = {onReroute, onStop, onArrived};
    const progress = useRef(onProgress);
    progress.current = onProgress;
    const meter = useRef(createPaceMeter()).current;
    const planned = useRef({route, pace});
    planned.current = {route, pace};
    const today = useCallback((t: number) => pace ? todayFactor(t) / pace.today : 1, [pace]);
    const onFix = (fix: Fix) => {
        const before = driver.follow, t = Date.now(), {route, pace} = planned.current;
        const actions = driver.fix(fix, t);
        const skied = route && pace && driver.follow !== before ? meter.fix(route, before, driver.follow, pace.today) : null;
        if (skied) noteToday(skied.real, skied.planned, t);
        run(actions);
    };
    const run = (actions: Action[]) => {
        setFollow(driver.follow);
        for (const a of actions) {
            if (a.type === 'reroute') { const r = planned.current.route; live.current.onReroute(a.at, r ? stopsPassed(r, driver.follow) : 0, driver.until); }
            else ((driver.follow.arrived && live.current.onArrived) || live.current.onStop)();
        }
    };

    useEffect(() => { setFollowing(true); return () => setFollowing(false); }, []);
    useEffect(() => { run(driver.setRoute(route, to, Date.now())); }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const t = Date.now();
        progress.current?.(route ? {timeLeft: barInfo(route, follow, t, today(t), driver.until).timeLeft, at: t} : null);
    }, [route, follow, today, driver]);

    useEffect(() => {
        const off = positionFeed.subscribe(onFix);
        const offErr = positionFeed.onError(key => run(driver.error(key)));
        if (lastFix && Date.now() - lastFix.t < NO_FIX_S * 1000) onFix(lastFix);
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

    const box = useBarHeight(showBar, onHeight, BAR_GAP);
    useBarMotion(box, showBar, onOpen);

    if (!showBar) return null;
    const after = route ? route.steps[Math.min(follow.step, route.steps.length - 1) + 2] ?? null : null;
    const info = route ? barInfo(route, follow, now, today(now), driver.until) : null;
    return (
        <div ref={box} className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]" style={bottom ? {bottom} : undefined}>
            {above && <div className="mb-2">{above}</div>}
            <FollowBar info={info} after={after} stop={info && info.stop !== null ? stopNames[info.stop] ?? null : null} noWay={route === null} onOpen={onOpen} onStop={onStop}/>
        </div>
    );
}

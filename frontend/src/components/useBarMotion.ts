import {useEffect, useLayoutEffect, useRef, type RefObject} from 'react'
import {flushSync} from 'react-dom'
import {barLeft, barOpened, grip, moves} from '../ui/sheetStage'
import type {BarBox} from '../ui/fold'
import {dragBegins} from '../ui/sheetDrag'
import {isWide} from './useSheetMotion'

const boxOf = (el: HTMLElement): BarBox => ({bottom: ((el.offsetParent as HTMLElement | null)?.clientHeight ?? 0) - el.offsetTop - el.offsetHeight, height: el.offsetHeight, side: el.offsetLeft});

/** Phones: how the bar in `ref` comes and goes, and that a pull up on it opens what it stands for, under the same finger. */
export function useBarMotion(ref: RefObject<HTMLElement>, shown: boolean, onOpen: () => void): void {
    const open = useRef(onOpen);
    open.current = onOpen;
    const box = useRef<BarBox>();
    const parent = useRef<HTMLElement | null>(null);
    // The sun panel moves it, and its text makes it taller. Off the page it can no longer be measured. The same object, as
    // the panel may come in the same moment, after the bar.
    useLayoutEffect(() => { if (ref.current) { box.current = Object.assign(box.current ?? {}, boxOf(ref.current)); parent.current = ref.current.parentElement; } });
    useLayoutEffect(() => {
        const el = ref.current;
        if (!shown || !el || isWide()) return;
        const now = () => ({el, parent: parent.current ?? el.parentElement!, box: box.current ?? boxOf(el)});
        barOpened(now());
        return () => barLeft(now());
    }, [shown, ref]);
    useEffect(() => {
        const el = ref.current;
        if (!shown || !el) return;
        let from: {x: number; y0: number; t0: number; target: EventTarget} | null = null;
        const onStart = (e: TouchEvent) => { from = e.touches.length === 1 && e.target && !isWide() ? {x: e.touches[0].clientX, y0: e.touches[0].clientY, t0: e.timeStamp, target: e.target} : null; };
        const onMove = (e: TouchEvent) => {
            if (!from) return;
            const dy = e.touches[0].clientY - from.y0;
            if (!dragBegins(dy)) return;
            const g = from;
            from = null;
            if (dy > 0 || Math.abs(e.touches[0].clientX - g.x) > -dy || !e.cancelable) return;
            e.preventDefault();
            flushSync(() => open.current());
            if (moves()) queueMicrotask(() => grip(g, e)); // once everything that came and went is known
        };
        el.addEventListener('touchstart', onStart, {passive: true});
        el.addEventListener('touchmove', onMove, {passive: false});
        return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); };
    }, [shown, ref]);
}

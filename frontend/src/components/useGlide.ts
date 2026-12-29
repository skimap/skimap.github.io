import {useEffect, useLayoutEffect, useRef, type RefObject} from 'react'
import {CALM, frames, spring, type Spring} from '../ui/spring'
import {moves} from '../ui/sheetStage'
import {isWide} from './useSheetMotion'

type Side = 'left' | 'right';
/** Where it lies in the app, without what only shifts it on the way: its top on a phone, a side of it on a laptop. */
function placeOf(el: HTMLElement, side: Side | undefined): number {
    const wide = isWide();
    let at = wide && side === 'right' ? el.offsetWidth : 0;
    for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) at += wide ? e.offsetLeft : e.offsetTop;
    return at;
}

/** Phones: what is in `ref` goes to a new height on the screen instead of jumping there. Laptops: with `side`, it goes
 *  along with the panel that pushes that side of it. */
export function useGlide(ref: RefObject<HTMLElement>, side?: Side): void {
    const m = useRef({el: null as HTMLElement | null, y: 0, room: '', run: null as {s: Spring; anim: Animation} | null}).current;
    // After every render: what moves it is above or below it, and not known here.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el?.offsetParent) { m.el = null; return; } // not there, or hidden
        const wide = isWide(), y = placeOf(el, side), room = `${window.innerWidth} ${window.innerHeight}`, by = m.y - y;
        const same = m.el === el && m.room === room;
        Object.assign(m, {el, y, room});
        if (!same || Math.abs(by) < 1 || !moves() || (wide && !side)) return;
        const at = m.run ? m.run.s.at(Number(m.run.anim.currentTime ?? 0) / 1000) : {x: 0, v: 0};
        m.run?.anim.cancel();
        const s = spring({from: at.x + by, to: 0, v: at.v, z: CALM});
        const anim = el.animate(frames(s, x => ({transform: wide ? `translateX(${x}px)` : `translateY(${x}px)`})), {duration: s.end * 1000});
        m.run = {s, anim};
        anim.onfinish = () => { if (m.run?.anim === anim) m.run = null; };
    });
    // What moved it without a render here is no news at the next one.
    useEffect(() => {
        const el = ref.current, row = el?.parentElement;
        if (!row || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => { if (ref.current && m.el === ref.current) m.y = placeOf(ref.current, side); });
        ro.observe(row);
        return () => ro.disconnect();
    }, [ref, m, side]);
}

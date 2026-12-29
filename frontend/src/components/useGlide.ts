import {useEffect, useLayoutEffect, useRef, type RefObject} from 'react'
import {CALM, frames, spring, type Spring} from '../ui/spring'
import {moves} from '../ui/sheetStage'
import {isWide} from './useSheetMotion'

/** Where it lies in the app, without what only shifts it on the way. */
function topOf(el: HTMLElement): number {
    let y = 0;
    for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop;
    return y;
}

/** Phones: what is in `ref` goes to a new height on the screen instead of jumping there. */
export function useGlide(ref: RefObject<HTMLElement>): void {
    const m = useRef({el: null as HTMLElement | null, y: 0, room: '', run: null as {s: Spring; anim: Animation} | null}).current;
    // After every render: what moves it is above or below it, and not known here.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el?.offsetParent) { m.el = null; return; } // not there, or hidden
        const y = topOf(el), room = `${window.innerWidth} ${window.innerHeight}`, by = m.y - y;
        const same = m.el === el && m.room === room;
        Object.assign(m, {el, y, room});
        if (!same || Math.abs(by) < 1 || !moves() || isWide()) return;
        const at = m.run ? m.run.s.at(Number(m.run.anim.currentTime ?? 0) / 1000) : {x: 0, v: 0};
        m.run?.anim.cancel();
        const s = spring({from: at.x + by, to: 0, v: at.v, z: CALM});
        const anim = el.animate(frames(s, x => ({transform: `translateY(${x}px)`})), {duration: s.end * 1000});
        m.run = {s, anim};
        anim.onfinish = () => { if (m.run?.anim === anim) m.run = null; };
    });
    // What moved it without a render here is no news at the next one.
    useEffect(() => {
        const el = ref.current, row = el?.parentElement;
        if (!row || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => { if (ref.current && m.el === ref.current) m.y = topOf(ref.current); });
        ro.observe(row);
        return () => ro.disconnect();
    }, [ref, m]);
}

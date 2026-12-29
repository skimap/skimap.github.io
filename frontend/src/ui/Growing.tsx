import {useLayoutEffect, useRef, type MutableRefObject, type ReactNode, type RefObject} from 'react'
import {CALM, frames, POP, spring, type Spring} from './spring'
import {moves, strip} from './sheetStage'

interface Card {box: RefObject<HTMLDivElement>; gone: MutableRefObject<HTMLElement | null>}
interface Size {w: number; h: number}

/** A card that grows and shrinks to what is in it: `what` says which content that is, null for none. The content goes in
 *  a `Grown`; the last one fades in its place. Like a list that unfolds, this is laid out on the way. */
export function useGrowing(what: string | null): Card {
    const box = useRef<HTMLDivElement>(null), gone = useRef<HTMLElement | null>(null);
    const m = useRef({what, el: null as HTMLElement | null, size: {w: 0, h: 0}, room: '', run: null as {s: Spring; from: Size; to: Size; end: () => void; anim: Animation} | null}).current;
    // After every render: other things change its size too.
    useLayoutEffect(() => {
        const el = box.current, old = gone.current, r = m.run, other = m.what !== what, was = m.size;
        gone.current = null;
        if (r && !other && m.el === el) return;
        const at = r ? r.s.at(Number(r.anim.currentTime ?? 0) / 1000).x / 100 : 1;
        const from = r ? {w: r.from.w + (r.to.w - r.from.w) * at, h: r.from.h + (r.to.h - r.from.h) * at} : was;
        r?.end();
        const size = {w: el?.offsetWidth ?? 0, h: el?.offsetHeight ?? 0}, room = `${window.innerWidth} ${window.innerHeight}`;
        const same = m.el === el && m.room === room;
        Object.assign(m, {what, el, size, room});
        if (!el || !other || !same || !moves()) return;
        const now = el.querySelector<HTMLElement>('[data-grown]');
        // Nothing in it is laid out anew on the way.
        const fixed = [el.children[0] as HTMLElement, ...(now ? [now] : [])], widths = fixed.map(e => e.offsetWidth);
        fixed.forEach((e, i) => { e.style.width = `${widths[i]}px`; });
        const s = spring({from: 0, to: 100, r: POP.r, z: size.h > from.h ? POP.z : CALM}), ms = s.end * 1000;
        if (old && !old.isConnected) {
            strip(old);
            Object.assign(old.style, {position: 'absolute', left: '0', top: `${(el.children[0] as HTMLElement).offsetHeight}px`, width: `${was.w}px`});
            el.append(old);
        }
        // With the height, which waits for the map to draw: a fade alone would run ahead of it.
        const fade = (e: HTMLElement, look: (x: number) => number) => e.animate(frames(s, x => ({opacity: String(Math.min(1, Math.max(0, look(x / 100)))), marginBottom: '0px'})), {duration: ms, fill: 'forwards'});
        const fades = [old && fade(old, x => 1 - 1.6 * x), now && fade(now, x => 1.6 * x - .6)];
        el.setAttribute('data-folding', '');
        const anim = el.animate(frames(s, x => ({width: `${from.w + (size.w - from.w) * x / 100}px`, height: `${from.h + (size.h - from.h) * x / 100}px`})), {duration: ms});
        const end = () => {
            anim.onfinish = null;
            anim.cancel();
            m.run = null;
            old?.remove();
            fades.forEach(a => a?.cancel());
            fixed.forEach(e => { e.style.width = ''; });
            el.removeAttribute('data-folding');
        };
        m.run = {s, from, to: size, end, anim};
        anim.onfinish = end;
    });
    return {box, gone};
}

export function Grown({card, className, children}: {card: Card; className?: string; children: ReactNode}) {
    const el = useRef<HTMLDivElement>(null);
    const {gone} = card;
    useLayoutEffect(() => {
        const it = el.current;
        return () => { gone.current = it; };
    }, [gone]);
    return <div ref={el} data-grown="" className={className}>{children}</div>;
}

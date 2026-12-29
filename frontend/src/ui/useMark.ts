import {useLayoutEffect, useRef, type RefObject} from 'react'
import {frames, SMALL, spring, type Spring} from './spring'
import {moves} from './sheetStage'

interface Box {x: number; y: number; w: number; h: number}

/** In a group of choices, the mark of the chosen one ([data-mark], which fills its button) slides there from the last one.
 *  The group must be `relative isolate`, so that the marks lie under all the words, and the buttons `relative`. */
export function useMark(group: RefObject<HTMLElement>, chosen: string | number | null): void {
    const m = useRef({chosen, room: 0, box: null as Box | null, run: null as {s: Spring; far: number; by: Box; anim: Animation} | null}).current;
    // After every render: the choices may lie elsewhere by now.
    useLayoutEffect(() => {
        const mark = group.current?.querySelector<HTMLElement>('[data-mark]'), button = mark?.parentElement;
        const was = m.box, other = m.chosen !== chosen, room = group.current?.offsetWidth ?? 0, same = m.room === room;
        const box = button ? {x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight} : null;
        Object.assign(m, {chosen, room, box});
        if (!other) return;
        const r = m.run;
        m.run = null;
        const at = r ? r.s.at(Number(r.anim.currentTime ?? 0) / 1000) : {x: 0, v: 0};
        r?.anim.cancel();
        if (!mark || !was || !box || !same || !box.w || !box.h || !moves()) return;
        // Where it is seen now, as what is still missing to its new place.
        const k = r ? at.x / r.far : 0, seen = (d: keyof Box) => was[d] + (r ? r.by[d] * k : 0) - box[d];
        const by = {x: seen('x'), y: seen('y'), w: seen('w'), h: seen('h')}, far = Math.hypot(by.x, by.y);
        if (far < 1) return;
        const v = r ? at.v / r.far * (r.by.x * by.x + r.by.y * by.y) / far : 0;
        const s = spring({from: far, to: 0, v, ...SMALL});
        const anim = mark.animate(frames(s, x => {
            const p = x / far;
            return {transformOrigin: '0 0', transform: `translate(${by.x * p}px, ${by.y * p}px) scale(${1 + by.w * p / box.w}, ${1 + by.h * p / box.h})`};
        }), {duration: s.end * 1000});
        m.run = {s, far, by, anim};
        anim.onfinish = () => { if (m.run?.anim === anim) m.run = null; };
    });
}

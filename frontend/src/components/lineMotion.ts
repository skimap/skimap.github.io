// The status line under the search field. A message drops in from the top, over the line that is there, and leaves the same
// way; one line fades into another in its place. What React took off the page leaves as a picture, as with sheets.
import {useLayoutEffect, type RefObject} from 'react'
import {moves, strip} from '../ui/sheetStage'
import {FADE_MS, frames, POP, spring, type Spring} from '../ui/spring'

interface Line {el: HTMLElement; message: boolean}
interface Gone extends Line {parent: HTMLElement; at: Partial<CSSStyleDeclaration>}

/** How far up it comes from, in px. */
const AWAY = -70;
let came: Line[] = [], gone: Gone[] = [];
let here: HTMLElement | null = null;
const runs = new WeakMap<HTMLElement, {s: Spring; anim: Animation}>();

const drop = (el: HTMLElement, from: number, to: number, v: number, then: () => void) => {
    const s = spring({from, to, v, r: POP.r, z: to === 0 ? POP.z : 1});
    const anim = el.animate(frames(s, y => ({transform: `translateY(${y}px)`, opacity: String(Math.min(1, Math.max(0, 1.5 - 1.5 * y / AWAY)))})), {duration: s.end * 1000, fill: to === 0 ? 'none' : 'forwards'});
    runs.set(el, {s, anim});
    anim.onfinish = () => { runs.delete(el); then(); };
};
const fade = (el: HTMLElement, from: number, to: number, then: () => void) => {
    el.animate([{opacity: String(from)}, {opacity: String(to)}], {duration: FADE_MS, easing: 'ease-out', fill: to ? 'none' : 'forwards'}).onfinish = then;
};

/** Once React is done with the page. */
function settle(): void {
    const left = gone.filter(g => !g.el.isConnected && g.el === here).pop(), now = came.filter(c => c.el.isConnected && c.el !== here).pop();
    gone = [];
    came = [];
    if (left) here = null;
    if (now) here = now.el;
    if (!moves()) return;
    if (left && left.parent.isConnected) {
        const {el, parent, at, message} = left, r = runs.get(el), p = r?.s.at(Number(r.anim.currentTime ?? 0) / 1000);
        r?.anim.cancel();
        strip(el);
        Object.assign(el.style, at, {zIndex: message ? '1' : '0'});
        parent.append(el);
        if (!now || (message && !now.message)) drop(el, p?.x ?? 0, AWAY, p?.v ?? 0, () => el.remove());
        else fade(el, 1, 0, () => el.remove());
    }
    if (now && (!left || (now.message && !left.message))) drop(now.el, AWAY, 0, 0, () => {});
    else if (now) fade(now.el, 0, 1, () => {});
}

/** For the element of one line; another line is another element. */
export function useLine(ref: RefObject<HTMLElement>, message: boolean): void {
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        came.push({el, message});
        queueMicrotask(settle);
        return () => {
            const parent = el.offsetParent as HTMLElement | null;
            if (!parent) return;
            gone.push({el, message, parent, at: {position: 'absolute', left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, maxWidth: 'none', margin: '0'}});
            queueMicrotask(settle);
        };
    }, [ref, message]);
}

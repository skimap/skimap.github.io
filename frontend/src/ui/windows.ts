// How the windows of a laptop come and go: a side panel slides in from its edge, a small window grows out of its button,
// a big one rises over the dim map. As with sheets (sheetStage.ts), React takes a closed window off the page at once and
// its picture is put back to leave, so nothing in the app has to know that something still moves.
import {useLayoutEffect, type RefObject} from 'react'
import {CALM, frames, POP, spring, type Spring} from './spring'
import {moves, strip} from './sheetStage'

type Look = (shown: number) => {transform?: string; opacity?: string};
export interface WindowKind {
    /** Only one of a name is on the page. */
    name: string;
    /** What moves, and how it looks when so much of it is there: 0 gone, 1 in place, a little more on the way there. */
    parts: (el: HTMLElement) => [HTMLElement, Look][];
    /** Damping of the way in; the way out is calm. */
    z: number;
}

const part = (x: number) => String(Math.min(1, Math.max(0, x)));
const panel = (name: string, side: 1 | -1): WindowKind => ({name, z: CALM, parts: el => {
    const far = side * (el.offsetWidth + 30); // its shadow too
    return [[el, x => ({transform: `translateX(${far * (1 - x)}px)`})]];
}});
export const LEFT_PANEL = panel('left', -1), RIGHT_PANEL = panel('right', 1);
/** It grows from its `transform-origin`. */
export const SMALL_WINDOW: WindowKind = {name: 'small', z: POP.z, parts: el => [[el, x => ({transform: `translateY(${-8 * (1 - x)}px) scale(${.86 + .14 * x})`, opacity: part(1.6 * x)})]]};
/** Its first child is what dims the map, the second is the window. */
export const BIG_WINDOW: WindowKind = {name: 'big', z: POP.z, parts: el => [
    [el.children[0] as HTMLElement, x => ({opacity: part(x)})],
    [el.children[1] as HTMLElement, x => ({transform: `translateY(${18 * (1 - x)}px) scale(${.95 + .05 * x})`, opacity: part(1.5 * x)})],
]};

/** The spring runs in these, so that it rests within half a pixel of a panel's place. */
const STEPS = 420;
interface Run {s: Spring; anims: Animation[]; /** The picture that leaves. */ el: HTMLElement | null}
const runs = new Map<string, Run>(), here = new Map<string, HTMLElement>();
let came: {kind: WindowKind; el: HTMLElement}[] = [];
let gone: {kind: WindowKind; el: HTMLElement; parent: HTMLElement; scrolled: [Element, number][]}[] = [];

function run(kind: WindowKind, el: HTMLElement, goes: boolean): void {
    const r = runs.get(kind.name), at = r ? r.s.at(Number(r.anims[0].currentTime ?? 0) / 1000) : {x: goes ? STEPS : 0, v: 0};
    r?.anims.forEach(a => { a.onfinish = null; a.cancel(); });
    r?.el?.remove();
    const s = spring({from: at.x, to: goes ? 0 : STEPS, v: at.v, r: POP.r, z: goes ? CALM : kind.z});
    const anims = kind.parts(el).map(([e, look]) => e.animate(frames(s, x => look(x / STEPS)), {duration: s.end * 1000, fill: goes ? 'forwards' : 'none'}));
    runs.set(kind.name, {s, anims, el: goes ? el : null});
    anims[0].onfinish = () => {
        runs.delete(kind.name);
        if (goes) el.remove();
    };
}

/** Once React is done with the page. */
function settle(): void {
    const left = gone, now = came;
    gone = [];
    came = [];
    for (const {kind, el, parent, scrolled} of left) {
        if (el.isConnected || here.get(kind.name) !== el) continue; // React's strict mode, which puts it together again
        here.delete(kind.name);
        if (!moves() || !parent.isConnected) continue;
        strip(el);
        parent.append(el);
        for (const [box, y] of scrolled) box.scrollTop = y;
        run(kind, el, true);
    }
    for (const {kind, el} of now) if (el.isConnected && here.get(kind.name) !== el) {
        here.set(kind.name, el);
        if (moves()) run(kind, el, false);
    }
}

/** For the outermost element of a window, in a component that is there only while the window is open. */
export function useWindowMotion(ref: RefObject<HTMLElement>, kind: WindowKind): void {
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        came.push({kind, el});
        queueMicrotask(settle);
        return () => {
            // Off the page it forgets where it was scrolled to.
            const scrolled = [...el.querySelectorAll('*')].filter(e => e.scrollTop > 0).map((e): [Element, number] => [e, e.scrollTop]);
            gone.push({kind, el, parent: el.parentElement!, scrolled});
            queueMicrotask(settle);
        };
    }, [ref, kind]);
}

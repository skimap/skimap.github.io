// What bottom sheets leave behind when they close. React takes a closed sheet off the page at once; its picture is put
// back without a name, a role or a use, and slides out. So nothing in the app has to know that something still moves,
// and a sheet whose data is already gone keeps its last content on the way.
// A sheet that folds turns into the bar that comes when it closes, and grows out of the bar that goes when it opens.
import {CALM, LIVELY, frames, spring} from './spring'
import {blackParts, fold, type BarBox} from './fold'
import {reducedMotion} from './motion'

/** float: a card that does not reach the screen's bottom edge; it rises a little and fades instead of sliding in. */
export type SheetPlace = 'edge' | 'float';

export interface Left {
    /** The same object each time for the same sheet. */
    key: object;
    el: HTMLElement;
    parent: HTMLElement;
    place: SheetPlace;
    /** Its height, px it was shifted down when it closed, and its speed (px/s). */
    h: number;
    y: number;
    v: number;
    /** Where its boxes were scrolled to; taking them off the page forgets it. */
    scrolled: Map<Element, [number, number]>;
    /** It turns into a bar, if one comes. `start`: how much of it shows when it begins to (ui/fold.ts). `box`: where the
     *  bar was going to lie, when the finger has begun it. */
    folds?: {start: number; box: BarBox | null};
}

/** A bar that went away: what it looked like and where it lay. */
export interface BarLeft {el: HTMLElement; parent: HTMLElement; box: BarBox}

interface Opened { key: object; el: HTMLElement; /** It came back from under the one that closed. */ back: boolean }

const FLOAT_MS = 200;
/** How long a covered sheet stays as it is, in ms. */
const COVER_MS = 180;
/** Under the sheets (1100), over everything they cover. */
const UNDER = '1099';

let left: Left[] = [];
let opened: Opened | null = null;
/** Which sheet a sheet came up over. */
const over = new WeakMap<object, object>();
const leaving = new Map<object, {shown: () => number; remove: () => void}>();
let barNew: BarLeft | null = null;
let barGone: BarLeft | null = null;
/** The picture that is turning into a bar, how far it is (0 to 1), and how fast (px/s). */
let folding: {bar: HTMLElement; at: () => {b: number; v: number}; remove: () => void} | null = null;

/** Whether anything may move at all. */
export const moves = (): boolean => !reducedMotion() && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

const isUnder = (key: object, top: object): boolean => {
    let at = over.get(top);
    for (let i = 0; at && i < 8; i++) {
        if (at === key) return true;
        at = over.get(at);
    }
    return false;
};

/** To call when a sheet is on the page, before it is painted. Returns how many px of it show at first: 0 comes up from
 *  the bottom, null is in place already. */
export function sheetOpened(key: object, el: HTMLElement): number | null {
    left = left.filter(l => l.key !== key); // React's strict mode takes a new sheet apart and puts it together again
    const again = leaving.get(key), before = left[left.length - 1];
    const back = !!before && isUnder(key, before.key);
    opened = {key, el, back};
    if (before && !back) over.set(key, before.key);
    if (!before) over.delete(key);
    queueMicrotask(settle);
    if (!moves()) return null;
    if (again) {
        const shown = again.shown();
        again.remove();
        return shown;
    }
    if (!back) return 0;
    // From behind the one that leaves: a taller sheet grows out of it.
    const shown = before.h - before.y;
    return shown < el.offsetHeight ? shown : null;
}

/** To call when a sheet closes or is taken off the page, before the next one opens. */
export function sheetLeft(l: Left): void {
    left.push(l);
    queueMicrotask(settle);
}

/** To call when a bar is on the page, before it is painted, and when it goes. */
export function barOpened(b: BarLeft): void {
    barNew = b;
    queueMicrotask(settle);
}
export function barLeft(b: BarLeft): void {
    barGone = b;
    queueMicrotask(settle);
}

/** For a sheet that opens: the bar that went in the same moment, for the sheet to grow out of. 1: from the bar's place,
 *  less when the last sheet was still on its way into it. */
export function takeBar(): (BarLeft & {b: number; v: number}) | null {
    const bar = barGone;
    if (!bar || bar.el.isConnected || !moves()) return null;
    const {b, v} = folding?.bar === bar.el ? folding.at() : {b: 1, v: 0};
    folding?.remove();
    barGone = null;
    return {...bar, b, v};
}

/** The black shape for a sheet that turns into this bar or grows out of it, with the bar's own text (ui/fold.ts). */
export function blackOf(bar: BarLeft): HTMLElement {
    const root = document.createElement('div'), face = bar.el.cloneNode(true) as HTMLElement;
    root.innerHTML = '<div data-fold="black"><div data-fold="top"></div><div data-fold="mid"></div><div data-fold="low"></div></div>';
    face.className = '';
    face.style.cssText = `left:${bar.box.side}px;right:${bar.box.side}px`;
    face.dataset.fold = 'face';
    root.append(face);
    strip(root);
    root.classList.add('fold-black');
    return root;
}

/** Once React is done with the page: what is really gone slides out, on top of the sheet it covered or under the one that covers it. */
function settle(): void {
    const all = left, top = opened, came = barNew, went = barGone;
    left = [];
    opened = barNew = barGone = null;
    if (!moves()) return;
    let taken = !came || came.el === went?.el; // or React's strict mode, which takes a new bar apart too
    for (const l of all) {
        if (l.el.isConnected || !l.parent.isConnected) continue;
        if (l.folds && came?.el.isConnected && !top) { foldInto(l, came); taken = true; }
        else slideOut(l, top && !top.back ? top.el : null);
    }
    if (went && !went.el.isConnected) dropBar(went);
    if (!taken && came!.el.isConnected) came!.el.animate([{transform: 'translateY(16px)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'});
}

function dropBar({el, parent}: BarLeft): void {
    if (folding?.bar === el) folding.remove();
    if (!parent.isConnected) return;
    const copy = el.cloneNode(true) as HTMLElement; // the finger may still be on the bar itself
    strip(copy);
    parent.append(copy);
    copy.animate([{transform: 'none', opacity: 1}, {transform: 'translateY(16px)', opacity: 0}], {duration: FLOAT_MS, easing: 'ease-out', fill: 'forwards'}).onfinish = () => copy.remove();
}

/** The bar is there and can be used, but is seen only once the sheet has become it. */
function foldInto(l: Left, bar: BarLeft): void {
    const {el, h, y} = l;
    folding?.remove();
    strip(el);
    const black = blackOf(bar);
    l.parent.append(el, black);
    for (const [box, [left, top]] of l.scrolled) { box.scrollLeft = left; box.scrollTop = top; }
    const {start, box: begun} = l.folds!;
    const f = fold(h, el.offsetWidth, begun ? start : Math.min(start, h - y), begun ?? bar.box);
    const s = spring({from: y, to: f.end, v: l.v, z: LIVELY});
    const anims = [{el, look: f.card}, ...blackParts(black, f)].map(p => p.el.animate(frames(s, p.look), {duration: s.end * 1000, fill: 'forwards'}));
    // The bar lies higher than the finger was told: the time slider of the sun view is back under it.
    const more = begun ? bar.box.bottom - begun.bottom : 0;
    if (Math.abs(more) > 1) {
        const lift = spring({from: 0, to: -more, z: CALM});
        anims.push(black.animate(frames(lift, up => ({transform: `translateY(${up}px)`})), {duration: lift.end * 1000, fill: 'forwards'}));
    }
    bar.el.style.opacity = '0';
    const place = () => s.at(Number(anims[0].currentTime ?? 0) / 1000);
    const remove = () => {
        anims.forEach(a => a.cancel());
        el.remove();
        black.remove();
        bar.el.style.opacity = '';
        if (leaving.get(l.key)?.remove === remove) leaving.delete(l.key);
        if (folding?.remove === remove) folding = null;
    };
    leaving.get(l.key)?.remove();
    leaving.set(l.key, {shown: () => Math.max(0, h - place().x), remove});
    folding = {bar: bar.el, at: () => { const p = place(); return {b: f.bar(p.x), v: p.v}; }, remove};
    let going = anims.length;
    anims.forEach(a => { a.onfinish = () => { if (!--going) remove(); }; });
}

function slideOut(l: Left, cover: HTMLElement | null): void {
    const {el, h} = l;
    strip(el);
    l.parent.append(el);
    for (const [box, [x, y]] of l.scrolled) { box.scrollLeft = x; box.scrollTop = y; }
    const at = (y: number) => ({transform: `translateY(${y}px)`});
    let shown = () => h - l.y, anim: Animation;
    if (cover) el.style.zIndex = UNDER;
    if (l.place === 'float') {
        anim = el.animate([{...at(l.y), opacity: 1}, {...at(l.y + 16), opacity: 0}], {duration: FLOAT_MS, easing: 'ease-out', fill: 'forwards'});
    } else if (cover) {
        // It waits until it is all but covered; what would stick out above the new sheet then goes down behind it.
        anim = el.animate([at(l.y), at(l.y)], {duration: COVER_MS});
        el.style.transform = `translateY(${l.y}px)`;
        anim.onfinish = () => {
            const s = spring({from: l.y, to: Math.max(l.y, h - cover.offsetHeight + 12), z: CALM});
            anim = el.animate(frames(s, at), {duration: Math.max(COVER_MS * 2, s.end * 1000), fill: 'forwards'});
            anim.onfinish = remove;
        };
    } else {
        const s = spring({from: l.y, to: h + 40, v: Math.max(0, l.v), z: CALM});
        anim = el.animate(frames(s, at), {duration: s.end * 1000, fill: 'forwards'});
        shown = () => Math.max(0, h - s.at(Number(anim.currentTime ?? 0) / 1000).x);
    }
    const remove = () => {
        anim.cancel();
        el.remove();
        if (leaving.get(l.key)?.remove === remove) leaving.delete(l.key);
    };
    leaving.get(l.key)?.remove();
    leaving.set(l.key, {shown, remove});
    if (!cover || l.place === 'float') anim.onfinish = remove;
}

/** Only the look stays. */
export function strip(el: HTMLElement): void {
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
    el.classList.add('sheet-left');
    for (const e of [el, ...Array.from(el.querySelectorAll('*'))]) for (const a of ['role', 'data-testid', 'data-focus', 'aria-label', 'aria-live', 'id', 'name']) {
        if (a === 'id' && e.namespaceURI !== el.namespaceURI) continue; // a drawing's gradient is found by it
        e.removeAttribute(a);
    }
    el.querySelectorAll('iframe').forEach(f => { f.removeAttribute('src'); f.removeAttribute('srcdoc'); f.style.visibility = 'hidden'; }); // it would load again
}

/** A finger that pulled on the bar and goes on to pull the sheet that opened. `target`: what it touched, which hears of
 *  its moves even when it is off the page. */
export interface Grip {x: number; y0: number; t0: number; target: EventTarget}
let taker: ((g: Grip, e: TouchEvent) => void) | null = null;
/** For the sheet that folds, while it is open. */
export function onGrip(take: (g: Grip, e: TouchEvent) => void): () => void {
    taker = take;
    return () => { if (taker === take) taker = null; };
}
export const grip = (g: Grip, e: TouchEvent): void => taker?.(g, e);
